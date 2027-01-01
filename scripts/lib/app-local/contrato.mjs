// Local app state is validated without opening the ledger.
//
// TRES CAPAS, la forma de `SPEC-tablero§14-B`: las ACCIONES (`lib/acciones/`) deciden, este
// CONTRATO dice qué forma tiene lo decidido, y la VISTA (`pantallas/*.mjs`) lo dibuja sin juzgar
// nada. Entre la acción y la vista viaja UN objeto por página (`estado`), con:
//   · la PROCEDENCIA por celda: cada fila trae su categoría de hoy y su `origen` (taxonomia ·
//     local:<n> · vivienda-mensual · par:… · manual), que es lo que explica un robo antes de que
//     ocurra;
//   · los HUECOS como dato: `{clase, glosa}`, con la clase en un vocabulario CERRADO y la glosa de
//     la tabla que ya existe (`GLOSAS_DE_ACCION`), puesta por quien arma el estado. La vista no
//     tiene glosas propias: sólo el glifo con que se dibuja cada clase;
//   · el TOKEN del plan en cada formulario que escribe (§5): sin token no hay botón.
//
// `validarEstado` es FAIL-CLOSED: un estado que no cumple el contrato no se dibuja (el despacho
// contesta 500 nombrado). Una vista que dibuja lo que le llegue termina mostrando un blanco donde
// faltaba un dato, y un blanco al lado de celdas que hablan se lee como un cálculo que no se hizo.

import { validChat } from "./contrato-cfo.mjs";
import { erroresDePuesta, erroresDeIngreso } from "./contrato-puesta.mjs";
import { erroresDeLimites } from "./contrato-limites.mjs";
import { RUTAS_DE_LINEA, erroresDeLinea } from "./contrato-linea.mjs";
import { RUTAS_APARATOS, erroresDeAparatos, idDePersona } from "./contrato-aparatos.mjs";
import { RUTAS_AGENTES, erroresDeAgentes } from "./contrato-agentes.mjs";
import { RUTAS_CONTADOR, erroresDeContador } from "./contrato-contador.mjs";
import { RUTAS_TARJETAS, erroresDeTarjetas } from "./contrato-tarjetas.mjs";
import { esClave, ESTADOS_DE_ORIGEN, erroresDeHuecos, errorDeToken, esConteo, RE_MES } from "./contrato-comun.mjs";
import { errorDeFila, errorDeSugerencia, errorDePropuesta, erroresDePropuestasAsesor, errorDeCampo, errorDeTarjetaConfirmar, errorDeConteo, errorDeFoto, errorDeOpcionesDeBaja } from "./contrato-piezas.mjs";
import { erroresDeListaDeHuecos, erroresDeHuecosPagina } from "./contrato-huecos.mjs";
import { erroresDeRefinanciar } from "./contrato-refinanciar.mjs";
import { erroresDeGasto } from "./contrato-gasto.mjs";
import { erroresDeRecurrentes } from "./contrato-suscripciones.mjs";
import { erroresDeEscenario } from "./contrato-escenario.mjs";
import { errorDeAplicado, erroresDeDeclararVivienda, erroresDeReglas, erroresDeAplicar } from "./contrato-reglas.mjs";
import { erroresDeCorregir } from "./contrato-corregir.mjs";
import { esPrimerEstado, erroresDeEstados } from "./contrato-estados.mjs";
import { erroresDePresupuesto } from "./contrato-presupuesto.mjs";
import { erroresDeNovedades, erroresDeSalud } from "./contrato-salud.mjs";
export { DIRECCIONES_DE_MESES, DIRECCIONES_DE_INTERES, ESTADOS_DE_ORIGEN, CLASES_DE_HUECO } from "./contrato-comun.mjs";
export { ESTADOS_DE_DATO_APP, CANALES_DE_DATO_APP, TIPOS_DE_TARJETA_CONFIRMACION, FORMAS_DE_TARJETA_CONFIRMACION } from "./contrato-piezas.mjs";
export { PASOS_DE_HUECOS, VIAS_DE_HUECO, ESTADOS_DE_PANEL } from "./contrato-huecos.mjs";
export { CLASES_DE_FUGA_APP, DIRECCIONES_DE_GASTO, CUBETAS_DE_GASTO, TIPOS_DE_PERIODO_APP, CLASES_DE_HABITO_APP, GRAFICAS_DE_HABITO_APP } from "./contrato-gasto.mjs";
export { CONFIANZAS_APP, DECISIONES_APP, ESTADOS_DE_DECISION_APP, TIPOS_DE_RECURRENTE_APP, CLASES_DE_COMISION_APP, CUMPLE_APP, LUGARES_DE_EVITAR_APP, VIDAS_APP, SECCIONES_DE_SUSCRIPCIONES, seccionDeRecurrente } from "./contrato-suscripciones.mjs";
export { ORDENES_DE_ESCENARIO_APP, VARIABLES_DE_ESCENARIO } from "./contrato-escenario.mjs";
export { ESTADOS_DE_APLICADO_APP, ARCHIVOS_APLICADOS_APP, LADOS_DE_REGLA } from "./contrato-reglas.mjs";
export { CAUSAS_DE_CORRECCION_APP, COMPONENTES_DE_ASERCION_APP, BASES_DE_LECTURA_APP, ESTADOS_DE_REVISION_APP, INTENTOS_DE_REVISION_APP, CAMBIOS_DE_LECTURA_APP } from "./contrato-corregir.mjs";
export { VIAS_DE_CARGA_APP, ESTADOS_DE_FILA_APP, ORIGENES_DE_NO_SE_PUDO_APP, VERIFICACIONES_APP, MOTIVOS_DE_RECEPCION_APP, ESTADOS_DE_LOTE_APP, RESULTADOS_DE_ESTADOS } from "./contrato-estados.mjs";
export { erroresDeSalud } from "./contrato-salud.mjs";

/** Bump when a previously supported screen becomes incompatible. */
export const VERSION_APP = 1;
/**
 * El puerto propio (§6.1): 8098 es de «Los Huecos» y 8099 del formulario. La letra decía 8097, pero
 * ése lo tomó la puerta por minutos de «Pagos y deuda» (recibo 0255), que `ops/pagos.sh` publicaba
 * en la tailnet con `tailscale serve` hasta su retiro (recibo 0283). Compartirlo hacía que apagar
 * una apagara la otra y, peor, un `serve` residual en ese puerto dejaría esta app —la que ESCRIBE—
 * al alcance de la tailnet. Por eso 8096: un puerto que ninguna superficie publica.
 */
export const PUERTO_APP = 8096;

/** D4: sólo esta superficie admite la imagen same-origin de `/recorte`; D-GASTO (2026-11-11): y el script same-origin de `/gasto.js`. Las demás conservan cero `src=` y cero script. */
export const CSP_APP_LOCAL = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; manifest-src 'self'; script-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

/**
 * LAS RUTAS, todas. Una ruta que no está acá no existe (404). Los GET sólo llevan FILTROS (la cola,
 * el mes, `todos`): ninguna identidad ni cifra viaja en una URL, porque el historial del navegador
 * se sincroniza. Todo lo que nombra una fila, un grupo o un plan va por POST.
 */
export const RUTAS = Object.freeze({
  portada: "/",
  historial: "/historial",
  entrar: "/entrar",
  ordenarCompras: "/gasto/ordenar",
  grupos: "/grupos",
  gruposSimular: "/grupos/simular",
  gruposGuardar: "/grupos/guardar",
  cola: "/cola",
  // Las ETIQUETAS (recibo 0346): beneficiario y atribución manuales, ortogonales a la categoría.
  // Ver es GET/POST con filtros; marcar SIMULA antes de guardar, y lo que se marca viaja en el CUERPO.
  etiquetas: "/etiquetas",
  etiquetasSimular: "/etiquetas/simular",
  etiquetasGuardar: "/etiquetas/guardar",
  colaSimular: "/cola/simular",
  colaGuardar: "/cola/guardar",
  propuestas: "/propuestas",
  propuestasSimular: "/propuestas/simular",
  propuestasGuardar: "/propuestas/guardar",
  asesorPropuestas: "/asesor/propuestas",
  asesorPropuestasSimular: "/asesor/propuestas/simular",
  asesorPropuestasAplicar: "/asesor/propuestas/aplicar",
  vivienda: "/vivienda",
  viviendaSimular: "/vivienda/simular",
  viviendaGuardar: "/vivienda/guardar",
  // SPEC-app-local PR 3 (recibo 0335): declarar (o reemplazar) y quitar la regla del TOTAL mensual. El
  // total viaja en el CUERPO del POST, jamás en la URL.
  viviendaDeclararSimular: "/vivienda/declarar/simular",
  viviendaDeclararGuardar: "/vivienda/declarar/guardar",
  viviendaQuitarSimular: "/vivienda/quitar/simular",
  viviendaQuitarGuardar: "/vivienda/quitar/guardar",
  // P5 · las REGLAS LOCALES (PR 3): verlas es GET; crear y quitar SIMULAN antes de guardar, y la regla
  // (su texto, sus importes) viaja en el CUERPO.
  reglas: "/reglas",
  reglasSimular: "/reglas/simular",
  reglasGuardar: "/reglas/guardar",
  reglasQuitarSimular: "/reglas/quitar/simular",
  reglasQuitarGuardar: "/reglas/quitar/guardar",
  // APLICAR AL LIBRO (PR 3): ver lo pendiente es GET; probar es simular (el `--dry-run` del hijo) y
  // aplicar vuelve a probar y compara el token.
  aplicar: "/aplicar",
  aplicarSimular: "/aplicar/simular",
  aplicarGuardar: "/aplicar/guardar",
  // P2 · corregir un mes (PR 5): filtros por GET; identidad, refs, causas y correcciones por POST.
  corregir: "/corregir",
  corregirElegir: "/corregir/elegir",
  corregirCausa: "/corregir/causa",
  corregirSimular: "/corregir/simular",
  // I3 (recibo 0389): la revisión del documento queda en espera o se descarta; el conjunto ya no viaja oculto.
  corregirPausar: "/corregir/pausar",
  corregirDescartar: "/corregir/descartar",
  corregirGuardar: "/corregir/guardar",
  corregirAutoSimular: "/corregir/auto/simular",
  corregirAutoGuardar: "/corregir/auto/guardar", corregirCsvSimular: "/corregir/csv/simular", corregirCsvGuardar: "/corregir/csv/guardar", corregirSinCuadrarSimular: "/corregir/sin-cuadrar/simular", corregirSinCuadrarGuardar: "/corregir/sin-cuadrar/guardar",
  recorte: "/recorte",
  // P4 · bandeja y carga (PR 6), dentro de «Tus estados de cuenta» desde FIC-99: mover y cargar SIMULAN antes de
  // guardar y lo que se carga (emisor, mes, vía) viaja en el CUERPO; «Todos» es la capa de texto, el OCR otro botón.
  bandejaOrdenarSimular: "/estados/ordenar/simular",
  bandejaOrdenarGuardar: "/estados/ordenar/guardar",
  bandejaCargarSimular: "/estados/cargar/simular",
  bandejaCargarGuardar: "/estados/cargar/guardar",
  // I4 «Tus estados de cuenta» (recibo 0392): elegir PDF con el selector nativo de la Mac. Ver es GET;
  // recibir es el ÚNICO POST multipart de la app (sólo `--app`, 127.0.0.1) y COPIA a la bandeja sin
  // incorporar nada; incorporar el lote y leer uno por OCR SIMULAN antes de guardar. El lote (sus sha)
  // viaja en el CUERPO.
  estados: "/estados",
  estadosRecibirGuardar: "/estados/recibir",
  estadosSimular: "/estados/simular",
  estadosGuardar: "/estados/guardar",
  estadosOcrSimular: "/estados/ocr/simular",
  estadosOcrGuardar: "/estados/ocr/guardar",
  tablero: "/tablero",
  // I10: compatibilidad; el CSV es una alternativa de Actualizar hoy.
  actividadCsvSimular: "/anotar/csv/simular",
  actividadCsvGuardar: "/anotar/csv/guardar",
  actividad: "/actividad",
  actividadSimular: "/actividad/simular",
  actividadGuardar: "/actividad/guardar",
  // I7: observar el portal tiene alcance propio; abrir no escribe, guardar compara el token.
  saldoHoy: "/saldo-hoy",
  saldoHoySimular: "/saldo-hoy/simular",
  saldoHoyGuardar: "/saldo-hoy/guardar",
  // I8: anotar un gasto provisional; abrir y retomar no escriben, guardar compara el token.
  anotar: "/anotar",
  anotarSimular: "/anotar/simular",
  anotarGuardar: "/anotar/guardar",
  // «Escríbelo en una línea»: sus rutas viven en `contrato-linea.mjs`.
  ...RUTAS_DE_LINEA,
  semana: "/semana",
  semanaSimular: "/semana/simular",
  semanaGuardar: "/semana/guardar", semanaDeshacerGuardar: "/semana/deshacer", semanaPreguntar: "/semana/preguntar",
  cfo: "/cfo", cfoModel: "/cfo/model",
  // P6 «Pagos hechos» (SPEC-finanzas§pago-hecho-4): marcar y retirar, cada uno SIMULA antes de guardar.
  pagos: "/pagos",
  pagosSimular: "/pagos/simular",
  pagosGuardar: "/pagos/guardar",
  pagosRetirarSimular: "/pagos/retirar/simular",
  pagosRetirarGuardar: "/pagos/retirar/guardar",
  // Altas PR 3 «Tu registro» y la ficha (recibo 0312): la lista es GET (no lleva identidad); abrir una
  // ficha, simularla y guardarla son POST, con la identidad (qué cosa, qué nombre) en el CUERPO.
  registro: "/registro",
  registroIngreso: "/registro/ingreso", registroIngresoSimular: "/registro/ingreso/simular", registroIngresoGuardar: "/registro/ingreso/guardar",
  registroFicha: "/registro/ficha",
  registroSimular: "/registro/simular",
  registroGuardar: "/registro/guardar",
  // I5 (recibo 0400): contestar un dato entre dos fuentes (usar el documento · mantener tu respuesta ·
  // pedir que se lea de un documento). SIMULA antes de guardar; la identidad viaja en el CUERPO.
  registroDatoSimular: "/registro/dato/simular",
  registroDatoGuardar: "/registro/dato/guardar",
  // PP7 (recibo 0418): el paso «confirmar» de UNA cuenta (tarjetas de una pregunta, la fuente por
  // botones sólo al cambiar, la diferencia lado a lado). Abrir no escribe; cada tarjeta SIMULA antes
  // de guardar por el acto de la ficha (`registro`) o el de la diferencia (`dato`), y la identidad
  // (qué cuenta, qué dato) viaja en el CUERPO.
  registroConfirmar: "/registro/confirmar",
  registroConfirmarSimular: "/registro/confirmar/simular",
  registroConfirmarGuardar: "/registro/confirmar/guardar",
  registroConfirmarDatoSimular: "/registro/confirmar/dato/simular",
  registroConfirmarDatoGuardar: "/registro/confirmar/dato/guardar",
  // D4 (recibo 0427): «Búscalo en tu estado de <mes>». Abrir lee los renglones del estado YA CARGADO
  // (no escribe); simular prueba el renglón como ancla; guardar aprende la regla y escribe el dato por
  // `señalar`. La identidad (qué tarjeta, qué dato) viaja en el CUERPO; el archivo, jamás.
  registroBuscar: "/registro/buscar",
  registroBuscarSimular: "/registro/buscar/simular",
  registroBuscarGuardar: "/registro/buscar/guardar",
  // Altas PR 5 «Dar de baja» (recibo 0314): retirar, reactivar y quitar, cada uno SIMULA antes de
  // guardar; la identidad (qué cosa, qué nombre, qué baja) viaja en el CUERPO.
  registroBajaSimular: "/registro/baja/simular",
  registroBajaGuardar: "/registro/baja/guardar",
  // Registrar un REFINANCIAMIENTO (recibo 0402): un préstamo nuevo que liquidó tarjetas. Mirar es GET;
  // registrarlo y deshacerlo SIMULAN antes de guardar, con todo lo tecleado en el CUERPO.
  refinanciar: "/registro/refinanciar",
  refinanciarSimular: "/registro/refinanciar/simular",
  refinanciarGuardar: "/registro/refinanciar/guardar",
  refinanciarDeshacerSimular: "/registro/refinanciar/deshacer/simular",
  refinanciarDeshacerGuardar: "/registro/refinanciar/deshacer/guardar",
  // «Confirmar un dato» de Tu registro (D-8, recibo 0319; FIC-100 lo junta a Tu registro): `/huecos` ya sólo redirige;
  // buscar el documento, leer sus renglones, simular y guardar son POST, con la identidad del dato en el CUERPO.
  huecos: "/huecos",
  huecosDocumento: "/huecos/documento",
  huecosCandidatos: "/huecos/candidatos",
  huecosSimular: "/huecos/simular",
  huecosGuardar: "/huecos/guardar",
  // D-9 «fijar el nivel» (recibo 0315): desde el tablero, por la puerta de `ops/presupuesto.sh
  // declarar`; SIMULA antes de guardar y el nivel viaja en el CUERPO.
  nivelSimular: "/tablero/nivel/simular", nivelGuardar: "/tablero/nivel/guardar",
  decidirSimular: "/tablero/decidir/simular", decidirGuardar: "/tablero/decidir/guardar", // «Por decidir»: the card's type travels in the BODY
  // «Armar escenario» (recibo 0331): mirar es GET (los valores de tu plan) o POST «Recalcular» (las
  // variables viajan en el CUERPO: un abono extra es una cifra, y una cifra no va en una URL);
  // «Usar este escenario» SIMULA antes de guardar.
  escenario: "/escenario",
  escenarioSimular: "/escenario/simular",
  escenarioGuardar: "/escenario/guardar",
  // «Tu gasto» (§5 de la hoja de ruta del asesor, pedido del capitán 2026-11-05): SÓLO LECTURA y
  // sólo en la Mac (D-R6): lleva nombres de comercio. Mirar es GET (el periodo y los filtros viajan
  // en la URL, D-GASTO 2026-11-11); el botón de cada recorte lleva a `/escenario` con las variables
  // en el CUERPO (POST «Recalcular»), así nada se escribe desde acá.
  gasto: "/gasto",
  // D-GASTO 2026-11-11: la ÚNICA excepción de JavaScript de la app (D6 sigue en las demás): el JS
  // ACOTADO de «Tu gasto», servido por este mismo origen (`script-src 'self'`). Sólo aisla series.
  gastoJs: "/gasto.js",
  // «Suscripciones y comisiones» (`SPEC-app-local§suscripciones`, D1 = a, PR 6): se llega desde una
  // tarjeta de «Tu gasto» y la barra marca «Tu gasto». Mirar es GET; «Ver qué pasaría» SIMULA las
  // decisiones (los radios viajan en el CUERPO, con el ancla de cada cargo) y guardar compara el token.
  suscripciones: "/suscripciones",
  suscripcionesSimular: "/suscripciones/simular",
  suscripcionesGuardar: "/suscripciones/guardar",
  // «Tu presupuesto» (pedido del capitán 2026-11-15, sobre el mock aprobado): el tope del mes, la
  // capacidad por nivel y lo gastado contra su referencia por categoría: el MISMO juez que el plan
  // (`escenario-disco`, una apertura). Mirar es GET. Los LÍMITES por categoría (FC-Entry 056 y 057)
  // se ponen o se retiran por la puerta de `set-declaracion`: SIMULA antes de guardar y el monto
  // viaja en el CUERPO (una cifra no va en una URL).
  presupuesto: "/presupuesto",
  presupuestoLimitesSimular: "/presupuesto/limites/simular",
  presupuestoLimitesGuardar: "/presupuesto/limites/guardar",
  // T3: sólo conteos, fechas y revisiones existentes. GET nunca ejecuta reparaciones.
  salud: "/salud",
  // P3 · «Novedades» (SPEC-app-local§hogar H13): qué versión corre y qué trajo, de las notas trackeadas
  // en `releases/`. SÓLO LECTURA, sin cifras (las notas pasan el gate de privacidad al cortarse).
  novedades: "/novedades",
  apagar: "/apagar", montos: "/montos", ...RUTAS_APARATOS, ...RUTAS_AGENTES, ...RUTAS_CONTADOR, ...RUTAS_TARJETAS,
});

/**
 * A DÓNDE LLEVA `/entrar`. La Mac abre en el TABLERO DEL HOGAR (decisión del capitán 2026-10-08, recibo 0303); el
 * TELÉFONO abre en «Tus tarjetas» (`RUTA_DE_ENTRADA_TELEFONO`): su única puerta son las tareas, y todo lo demás cuelga
 * de ellas con «← Tus tarjetas». La lista es CERRADA: `/entrar?ruta=` jamás redirige a una ruta que no esté acá
 * (un destino desconocido cae a la entrada de quien pide), así la URL de entrada no puede llevar a ningún otro lado.
 */
export const RUTA_DE_ENTRADA = RUTAS.tablero;
export const RUTA_DE_ENTRADA_TELEFONO = RUTAS.tarjetas;
export const PASO_CONFIRMAR_UN_DATO = `${RUTAS.registro}#confirmar-un-dato`; // el paso vive dentro de Tu registro (FIC-100)
export const RUTAS_DE_ENTRADA = Object.freeze([RUTAS.tablero, RUTAS.portada, PASO_CONFIRMAR_UN_DATO, RUTAS.tarjetas]);

/**
 * Las rutas RETIRADAS y a dónde llevan ahora (un GET recibe 303 a su destino, jamás 404: un marcador
 * viejo del capitán sigue llegando). `/graficas` se retiró en el recibo 0318 (D-5): el tablero ya trae sus figuras.
 */
export const LISTA_DE_LA_BANDEJA = `${RUTAS.estados}#bandeja`; // la lista vive dentro de «Tus estados de cuenta» (FIC-99)
export const RUTAS_RETIRADAS = Object.freeze({ "/graficas": RUTAS.tablero,
  "/bandeja": RUTAS.estados, [RUTAS.salud]: RUTAS.registro, [RUTAS.huecos]: PASO_CONFIRMAR_UN_DATO, [RUTAS.actividad]: `${RUTAS.anotar}?via=csv`,
  // «Comentar» se retiró (FC-Entry 052): sus rutas llevan al tablero.
  "/comentarios": RUTAS.tablero, "/comentarios/nuevo": RUTAS.tablero, "/comentarios/simular": RUTAS.tablero, "/comentarios/guardar": RUTAS.tablero });

/** Las únicas puertas que admiten el CSV codificado de hasta un megabyte. */
export const RUTAS_CSV_ACTIVIDAD = Object.freeze([RUTAS.actividadSimular, RUTAS.actividadGuardar,
  RUTAS.actividadCsvSimular, RUTAS.actividadCsvGuardar]);

/** Las páginas que existen. Una página nueva entra acá y en `validarEstado`, o no se dibuja. */
export const PAGINAS = Object.freeze(["ingreso", "contador", "ordenarCompras", "portada", "historial", "grupos", "cola", "etiquetas", "propuestas", "asesor-propuestas", "vivienda", "reglas", "aplicar", "corregir", "estados", "tablero", "pagos", "registro", "ficha", "baja", "refinanciar", "huecos", "escenario", "gasto", "suscripciones", "presupuesto", "novedades", "aparatos", "semana", "cfo", "actividad", "saldoHoy", "anotar", "confirmar", "buscar", "rechazo", "apagada", "tarjetas", "hogares", "libro", "datos"]);

// A2: the pure projection's vocabularies, which a test holds identical to historial-cambios; an author may also be a person id.
export const CAMPOS_DE_HISTORIAL = Object.freeze({
  accion: ["editar", "retirar", "reactivar", "quitar", "marcar", "verificar", "categorizar", "cargar", "ordenar", "guardar", "otro"],
  entidad: ["tarjeta", "prestamo", "cuenta", "ingreso", "prestacion", "gasto_fijo", "evento", "meta", "seguro", "regla", "etiqueta", "modelo", "documento", "pago", "declaracion", "categorizacion", "semana", "actividad", "comentario", "suscripcion", "sin-registro"],
  quien: ["titular", "pareja", "cfo", "otra", "sin-registro"],
  dispositivo: ["mac", "telefono", "laptop", "otro", "sin-registro"],
  via: ["terminal", "app-local", "hogar", "sin-registro"],
  resultado: ["guardado", "sin-cambios", "cambios-con-error", "rechazado", "sin-detalle"],
});

/**
 * «Tu registro» y la ficha: las cosas que tienen ficha y los dos modos de abrirla. Los MISMOS
 * vocabularios del acto (`ENTIDADES_DE_REGISTRO`, `MODOS` de `acciones/registro.mjs`; un test los
 * cruza: acá se repiten porque este módulo no importa nada). Los ESTADOS de un origen son los de
 * `estadoDeCampo` (`verificacion.mjs`).
 */
export const ENTIDADES_DE_FICHA = Object.freeze(["tarjeta", "prestamo", "cuenta"]);
export const MODOS_DE_FICHA = Object.freeze(["alta", "editar"]);
export { ETAPAS_DE_PUESTA, VIAS_DE_PUESTA } from "./contrato-puesta.mjs";
/** Las tres bajas de una ficha: el MISMO vocabulario de `ACCIONES_DE_BAJA` (`acciones/baja.mjs`; un test los cruza). */
export const ACCIONES_DE_BAJA_APP = Object.freeze(["retirar", "reactivar", "quitar"]);
/** Los niveles que la app fija (D-9): los tres ratificados de `NIVELES_DE_AJUSTE` (un test los cruza). */
export const NIVELES_FIJABLES = Object.freeze(["conservador", "moderado", "agresivo"]);

/**
 * P6 · los estados de una marca «ya lo pagué» y las deudas que se marcan: los MISMOS vocabularios de
 * `pago-hecho.mjs` (un test los cruza; acá se repiten porque este módulo no importa nada).
 */
export const ESTADOS_DE_MARCA = Object.freeze(["declarado", "confirmado", "monto-distinto", "no-encontrado", "ambiguo", "sin-carril", "retirado"]);
export const ENTIDADES_DE_MARCA = Object.freeze(["tarjeta", "prestamo", "gasto_fijo"]);

/** Las colas de P1, por nombre. Los FILTROS viven en `acciones/reclasificar.mjs` (`COLAS`). */
export const NOMBRES_DE_COLA = Object.freeze(["pendientes", "sueltas", "liquidacion", "finiquito", "boda"]);
/**
 * Las ETIQUETAS (recibo 0346): los MISMOS catálogos cerrados de `lib/etiquetas.mjs`
 * (`BENEFICIARIOS` / `ATRIBUCIONES`; un test los cruza; acá se repiten porque este módulo no
 * importa nada). «Sin asignar» es la AUSENCIA del campo, no un valor.
 */
export const BENEFICIARIOS_APP = Object.freeze(["padres"]);
export const ATRIBUCIONES_APP = Object.freeze(["propia", "hermano"]);
/**
 * El GLIFO de cada clase, para dibujarla con glifo y PALABRA dentro de su renglón (el color solo no
 * sobrevive al gris ni al sol). `⚠` lo que pide una decisión del capitán, `✗` lo que se negó, `↻`
 * lo que se volvió viejo debajo, `·` lo que no hace nada.
 */
export const GLIFO_DE_HUECO = Object.freeze({
  robo: "⚠", "quitar-borra": "⚠", "falta-segundo-si": "⚠", "simulacion-caducada": "↻", "grupo-cambio": "↻", "fila-no-esta": "↻",
  "mes-ya-no-ambiguo": "↻", "resolucion-caducada": "↻", "solicitud-ya-pedida": "·", "no-guardada": "·", "sin-respuestas": "·", "nada-que-quitar": "·",
});

/** El glifo de una clase: el de la tabla, o `✗` (se negó). */
export function glifoDeHueco(clase) {
  return Object.hasOwn(GLIFO_DE_HUECO, clase) ? GLIFO_DE_HUECO[clase] : "✗";
}

export const ACTOS_DE_DATO_APP = Object.freeze(["usar-documento", "mantener-respuesta", "solicitar"]);
export const PASOS_DE_CUENTA_APP = Object.freeze(["estados", "saldo-hoy", "confirmar"]);
export const RESPUESTAS_DE_CONFIRMACION = Object.freeze(["si", "cambio"]);
/** D4: los pasos de «Búscalo en tu estado» y lo que se busca (lo cruza un test con el acto). */
export const PASOS_DE_BUSCAR = Object.freeze(["renglones", "sin-renglones", "simulacion"]);
export const CAMPOS_DE_BUSCAR_APP = Object.freeze(["pago_minimo"]);

/**
 * EL VALIDADOR, fail-closed. Devuelve la lista de errores (vacía = válido). No arregla nada.
 * @returns {string[]}
 */
export function validarEstado(estado) {
  if (!estado || typeof estado !== "object") return ["estado-no-objeto"];
  const e = [];
  if (estado.version !== VERSION_APP) e.push("version-desconocida");
  if (!PAGINAS.includes(estado.pagina)) return [...e, `pagina-desconocida:${estado.pagina}`];
  e.push(...erroresDeHuecos(estado.huecos ?? [], "pagina"));
  if (estado.pagina === "cfo" && !validChat(estado.chat)) e.push("cfo:invalid-chat");
  if (estado.pagina === "historial") {
    const h = estado.historial;
    if (!h || h.ok !== true || !["ausente", "disponible"].includes(h.estado)
      || !Number.isInteger(h.total) || h.total < 0 || !Number.isInteger(h.omitidos) || h.omitidos < 0
      || !Number.isInteger(h.pagina) || !Number.isInteger(h.paginas) || h.pagina < 1 || h.pagina > h.paginas
      || h.paginas !== Math.max(1, Math.ceil(h.total / 50)) || !Array.isArray(h.registros)
      || h.registros.length !== Math.min(50, Math.max(0, h.total - (h.pagina - 1) * 50))
      || (h.estado === "ausente" && (h.total !== 0 || h.omitidos !== 0))) return [...e, "historial:forma-invalida"];
    for (const r of h.registros) {
      if (!r || typeof r !== "object" || Object.keys(r).length !== 7
        || typeof r.inicio !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(r.inicio)
        || !Number.isFinite(Date.parse(r.inicio))
        || Object.entries(CAMPOS_DE_HISTORIAL).some(([k, valores]) => !valores.includes(r[k]) && !(k === "quien" && idDePersona(r[k])))) e.push("historial:registro-invalido");
    }
  }
  const filas = (lista, donde) => {
    if (!Array.isArray(lista)) { e.push(`${donde}:no-lista`); return; }
    lista.forEach((f, i) => { const x = errorDeFila(f, `${donde}#${i}`); if (x) e.push(x); });
  };
  if (estado.pagina === "grupos") {
    // Las colas de «Cuando termines»: un CONTEO por cola conocida (nada de filas, nada de montos).
    if (!Array.isArray(estado.colas)) e.push("grupos:colas-no-lista");
    else estado.colas.forEach((c, i) => {
      if (!NOMBRES_DE_COLA.includes(c?.nombre) || !Number.isInteger(c?.n) || c.n < 0) e.push(`grupos:cola#${i}:forma`);
    });
    if (typeof estado.vivienda?.declarada !== "boolean") e.push("grupos:vivienda-sin-forma");
    if (estado.tarjeta) {
      const t = estado.tarjeta;
      filas(t.ejemplos, "ejemplos");
      if (!Array.isArray(t.menu)) e.push("menu-no-lista");
      const xs = errorDeSugerencia(t.sugerencia ?? null, t.menu, "tarjeta");
      if (xs) e.push(xs);
      if (t.sugerenciaMotivo != null && typeof t.sugerenciaMotivo !== "string") e.push("tarjeta:sugerencia-motivo-no-texto");
      for (const k of ["saltar", "partir"]) if (t[k]) { const x = errorDeToken(t[k].token, k); if (x) e.push(x); }
      if (t.simulacion) {
        const s = t.simulacion;
        e.push(...erroresDeHuecos(s.huecos ?? [], "simulacion"));
        if (s.ok) {
          const x = errorDeToken(s.token, "simulacion");
          if (x) e.push(x);
          filas(s.robo ?? [], "robo");
        }
      }
    }
  }
  if (estado.pagina === "cola") {
    if (!NOMBRES_DE_COLA.includes(estado.cola)) e.push(`cola-desconocida:${estado.cola}`);
    filas(estado.filas, "cola");
    if (estado.simulacion?.ok) { const x = errorDeToken(estado.simulacion.token, "simulacion"); if (x) e.push(x); }
  }
  if (estado.pagina === "etiquetas") {
    // Los filtros se VALIDAN contra los catálogos: un estado con una etiqueta inventada no se
    // dibuja (la vista jamás inventa, y el contrato tampoco la deja pasar).
    const f = estado.filtros ?? {};
    if (f.beneficiario != null && f.beneficiario !== "" && !BENEFICIARIOS_APP.includes(f.beneficiario)) e.push(`etiquetas:beneficiario-desconocido:${f.beneficiario}`);
    if (f.atribucion != null && f.atribucion !== "" && !ATRIBUCIONES_APP.includes(f.atribucion)) e.push(`etiquetas:atribucion-desconocida:${f.atribucion}`);
    if (f.lado != null && f.lado !== "" && f.lado !== "cargo" && f.lado !== "abono") e.push(`etiquetas:lado-desconocido:${f.lado}`);
    if (f.convencion != null && f.convencion !== "" && f.convencion !== "deuda" && f.convencion !== "activo") e.push(`etiquetas:convencion-desconocida:${f.convencion}`);
    filas(estado.filas, "etiquetas");
    for (const x of estado.filas ?? []) {
      if (x.etiqueta != null && (typeof x.etiqueta !== "object" || (x.etiqueta.beneficiario != null && !BENEFICIARIOS_APP.includes(x.etiqueta.beneficiario)) || (x.etiqueta.atribucion != null && !ATRIBUCIONES_APP.includes(x.etiqueta.atribucion)))) {
        e.push("etiquetas:etiqueta-fuera-del-catalogo");
      }
    }
    const peso = (donde, valor) => { if (valor != null && !Number.isInteger(valor)) e.push(`etiquetas:${donde}-no-entero`); };
    peso("base", estado.base?.peso_centavos);
    peso("vista", estado.vista?.peso_centavos);
    if (!Number.isInteger(estado.vista?.sin_asignar)) e.push("etiquetas:sin-asignar-no-entero");
    const s = estado.simulacion;
    if (s) {
      if (s.ok) {
        const x = errorDeToken(s.token, "simulacion");
        if (x) e.push(x);
        if (!Number.isInteger(s.aceptadas)) e.push("etiquetas:simulacion-sin-aceptadas");
      } else e.push(...erroresDeHuecos(s.huecos ?? [], "simulacion"));
    }
  }
  if (estado.pagina === "vivienda") {
    if (estado.mes != null) filas(estado.candidatas ?? [], "candidatas");
    if (estado.simulacion?.ok) { const x = errorDeToken(estado.simulacion.token, "simulacion"); if (x) e.push(x); }
    if (estado.mes == null) e.push(...erroresDeDeclararVivienda(estado));
  }
  if (estado.pagina === "reglas") e.push(...erroresDeReglas(estado));
  if (estado.pagina === "aplicar") e.push(...erroresDeAplicar(estado));
  if (estado.pagina === "corregir") e.push(...erroresDeCorregir(estado));
  if (estado.pagina === "estados") e.push(...erroresDeEstados(estado));
  if (estado.pagina === "portada") {
    const x = errorDeAplicado(estado.aplicado, "portada");
    if (x) e.push(x);
  }
  if (estado.pagina === "propuestas") {
    if (!Array.isArray(estado.propuestas)) e.push("propuestas-no-lista");
    else estado.propuestas.forEach((p, i) => { const x = errorDePropuesta(p, `propuesta#${i}`); if (x) e.push(x); });
  }
  if (estado.pagina === "asesor-propuestas") e.push(...erroresDePropuestasAsesor(estado));
  if (estado.pagina === "pagos") {
    if (!Array.isArray(estado.por_pagar)) e.push("pagos:por-pagar-no-lista");
    else estado.por_pagar.forEach((x, i) => { if (!ENTIDADES_DE_MARCA.includes(x?.entidad) || typeof x?.etiqueta !== "string" || !Array.isArray(x?.tipos) || !x.tipos.length) e.push(`pagos:por-pagar#${i}:forma`); });
    if (estado.cobertura != null && (!["ciego", "vacia", "parcial", "completa"].includes(estado.cobertura.nivel) || typeof estado.cobertura.frase !== "string")) e.push("pagos:cobertura-sin-forma");
    if (!Array.isArray(estado.marcas)) e.push("pagos:marcas-no-lista");
    else estado.marcas.forEach((x, i) => {
      if (!Number.isInteger(x?.id) || !ENTIDADES_DE_MARCA.includes(x?.entidad)) e.push(`pagos:marca#${i}:forma`);
      if (!ESTADOS_DE_MARCA.includes(x?.estado)) e.push(`pagos:marca#${i}:estado-desconocido:${x?.estado}`);
      if (typeof x?.glosa !== "string" || x.glosa.length < 8) e.push(`pagos:marca#${i}:sin-glosa`);
      if (!Number.isInteger(x?.monto_centavos)) e.push(`pagos:marca#${i}:monto-no-entero`);
    });
    const s = estado.simulacion;
    if (s) {
      e.push(...erroresDeHuecos(s.huecos ?? [], "pagos.simulacion"));
      if (s.ok) {
        const x = errorDeToken(s.token, "pagos.simulacion");
        if (x) e.push(x);
        if (!s.antes || !s.despues) e.push("pagos.simulacion:sin-antes-o-despues");
      }
    }
  }
  if (estado.pagina === "datos" && (!estado.datos || typeof estado.datos !== "object")) e.push("datos:sin-datos");
  if (estado.pagina === "registro") {
    for (const ent of ENTIDADES_DE_FICHA) {
      if (!Array.isArray(estado.fichas?.[ent])) { e.push(`registro:${ent}-no-lista`); continue; }
      estado.fichas[ent].forEach((f, i) => {
        if (typeof f?.etiqueta !== "string" || !f.etiqueta) e.push(`registro:${ent}#${i}:sin-etiqueta`);
        if (!Array.isArray(f?.campos)) e.push(`registro:${ent}#${i}:campos-no-lista`);
        else f.campos.forEach((c, j) => { const x = errorDeCampo(c, `registro:${ent}#${i}.campo#${j}`); if (x) e.push(x); });
        const x = errorDeConteo(f?.conteo, `registro:${ent}#${i}`);
        if (x) e.push(x);
        if (f?.primer_estado != null && (ent === "prestamo" || !esPrimerEstado(f.primer_estado))) e.push(`registro:${ent}#${i}:primer-estado`);
      });
    }
    const x = errorDeConteo(estado.resumen, "registro:resumen");
    if (x) e.push(x);
    if (!Array.isArray(estado.pide)) e.push("registro:pide-no-lista");
    else estado.pide.forEach((p, i) => {
      if (!ENTIDADES_DE_FICHA.includes(p?.entidad) || typeof p?.etiqueta !== "string" || typeof p?.campo !== "string") e.push(`registro:pide#${i}:forma`);
    });
    if (!estado.retiradas || !Array.isArray(estado.retiradas.tarjeta) || !Array.isArray(estado.retiradas.prestamo)) e.push("registro:retiradas-sin-forma");
    if (estado.puesta != null) e.push(...erroresDePuesta(estado.puesta));
    if (estado.confirmar != null) e.push(...(typeof estado.confirmar.tablero !== "string" ? ["huecos:sin-tablero"] : estado.confirmar.lista == null ? (typeof estado.confirmar.motivo === "string" ? [] : ["huecos:sin-motivo"]) : erroresDeListaDeHuecos(estado.confirmar.lista)));
  }
  if (estado.pagina === "ficha") {
    if (!ENTIDADES_DE_FICHA.includes(estado.entidad)) return [...e, `ficha:entidad-desconocida:${estado.entidad}`];
    if (!MODOS_DE_FICHA.includes(estado.modo)) e.push(`ficha:modo-desconocido:${estado.modo}`);
    if (typeof estado.etiqueta !== "string" || (estado.modo === "editar" && !estado.etiqueta)) e.push("ficha:sin-etiqueta");
    if (!Array.isArray(estado.campos) || !estado.campos.length) e.push("ficha:campos-no-lista");
    else estado.campos.forEach((c, j) => { const x = errorDeCampo(c, `ficha.campo#${j}`); if (x) e.push(x); });
    if (!Array.isArray(estado.participantes)) e.push("ficha:participantes-no-lista");
    if (!Array.isArray(estado.papeles)) e.push("ficha:papeles-no-lista");
    if (estado.vuelta != null && ((estado.vuelta.pendiente != null && !esClave(estado.vuelta.pendiente))
      || (estado.vuelta.de != null && (typeof estado.vuelta.de !== "string" || estado.vuelta.de.length > 80)))) e.push("ficha:vuelta-sin-forma");
    if (estado.modo === "editar") { const x = errorDeConteo(estado.conteo, "ficha"); if (x) e.push(x); }
    if (estado.modo === "editar") { const x = errorDeOpcionesDeBaja(estado.baja, "ficha"); if (x) e.push(x); }
    const d = estado.dato_sim;
    if (d != null) {
      if (!d.ok || !ACTOS_DE_DATO_APP.includes(d.acto) || typeof d.bandera !== "string") e.push("ficha.dato_sim:sin-forma");
      else { const x = errorDeToken(d.token, "ficha.dato_sim"); if (x) e.push(x); }
      if (estado.simulacion) e.push("ficha.dato_sim:con-simulacion");
    }
    const s = estado.simulacion;
    if (s) {
      e.push(...erroresDeHuecos(s.huecos ?? [], "ficha.simulacion"));
      if (s.ok) {
        const x = errorDeToken(s.token, "ficha.simulacion");
        if (x) e.push(x);
        for (const k of ["antes", "despues"]) { const y = errorDeFoto(s[k], `ficha.simulacion.${k}`); if (y) e.push(y); }
        if (!Array.isArray(s.detalle) || !Array.isArray(s.marcas) || !Array.isArray(s.pierde)) e.push("ficha.simulacion:sin-detalle");
        if (!s.pedido || typeof s.pedido !== "object") e.push("ficha.simulacion:sin-pedido");
      } else {
        if (!Array.isArray(s.errores) || !s.errores.length) e.push("ficha.simulacion:rechazo-sin-errores");
        else s.errores.forEach((x, i) => { if (typeof x?.glosa !== "string" || x.glosa.length < 8) e.push(`ficha.simulacion:error#${i}:sin-glosa`); });
      }
    }
  }
  if (estado.pagina === "buscar") {
    if (estado.entidad !== "tarjeta" || typeof estado.etiqueta !== "string" || !estado.etiqueta) e.push("buscar:sin-tarjeta");
    if (!CAMPOS_DE_BUSCAR_APP.includes(estado.campo)) e.push(`buscar:campo-desconocido:${estado.campo}`);
    if (!PASOS_DE_BUSCAR.includes(estado.paso)) return [...e, `buscar:paso-desconocido:${estado.paso}`];
    if (estado.de != null && (typeof estado.de !== "string" || estado.de.length > 80)) e.push("buscar:de-sin-forma");
    if (estado.mes != null && !RE_MES.test(estado.mes)) e.push("buscar:mes-sin-forma");
    if (estado.paso !== "sin-renglones" && estado.mes == null) e.push("buscar:sin-mes");
    const r = estado.renglones;
    if (estado.paso === "renglones") {
      if (!r || !Array.isArray(r.lista) || !r.lista.length) e.push("buscar:renglones-no-lista");
      else r.lista.forEach((x, i) => { if (!Number.isInteger(x?.indice) || typeof x?.valor !== "string" || typeof x?.contexto !== "string") e.push(`buscar:renglon#${i}:forma`); });
      if (r && (typeof r.huella !== "string" || !/^[0-9a-f]{64}$/.test(r.huella))) e.push("buscar:renglones-sin-huella");
    }
    if (estado.paso === "simulacion") {
      const sim = estado.simulacion;
      const x = errorDeToken(sim?.token, "buscar.simulacion");
      if (x) e.push(x);
      if (!Number.isInteger(sim?.indice) || typeof sim?.huella !== "string") e.push("buscar.simulacion:sin-renglon");
    }
    if (estado.paso === "sin-renglones" && (estado.renglones != null || estado.simulacion != null)) e.push("buscar:sin-renglones-con-datos");
  }
  if (estado.pagina === "confirmar") {
    if (!ENTIDADES_DE_FICHA.includes(estado.entidad)) return [...e, `confirmar:entidad-desconocida:${estado.entidad}`];
    if (typeof estado.etiqueta !== "string" || !estado.etiqueta) e.push("confirmar:sin-etiqueta");
    if (estado.de != null && (typeof estado.de !== "string" || estado.de.length > 80)) e.push("confirmar:de-sin-forma");
    if (!Array.isArray(estado.pasos) || estado.pasos.some((s) => !PASOS_DE_CUENTA_APP.includes(s))) e.push("confirmar:pasos-sin-forma");
    if (typeof estado.al_dia !== "boolean" || !Number.isSafeInteger(estado.n) || estado.n < 0) e.push("confirmar:estado-sin-forma");
    if (!Array.isArray(estado.tarjetas)) e.push("confirmar:tarjetas-no-lista");
    else estado.tarjetas.forEach((t, i) => { const x = errorDeTarjetaConfirmar(t, `confirmar.tarjeta#${i}`); if (x) e.push(x); });
    // D1 (recibo 0423): «¿cuánto debes hoy?», sólo en tarjeta y préstamo, un importe entero o nada.
    const dh = estado.deuda_hoy;
    if (dh != null) {
      if (dh.tipo !== "deuda-hoy" || !["tarjeta", "prestamo"].includes(estado.entidad) || typeof dh.bandera !== "string" || typeof dh.campo !== "string") e.push("confirmar.deuda_hoy:sin-forma");
      else if (dh.valor != null && !Number.isInteger(dh.valor)) e.push("confirmar.deuda_hoy:importe-no-entero");
      else if (dh.origen != null && !ESTADOS_DE_ORIGEN.includes(dh.origen.estado)) e.push("confirmar.deuda_hoy:origen-desconocido");
      else if (estado.tarjetas?.some?.((t) => t.campo === dh.campo)) e.push("confirmar.deuda_hoy:duplica-tarjeta");
    }
    if (!Array.isArray(estado.campos)) e.push("confirmar:campos-no-lista");
    else estado.campos.forEach((c, j) => { const x = errorDeCampo(c, `confirmar.campo#${j}`); if (x) e.push(x); });
    const d = estado.dato_sim;
    if (d != null) {
      if (!d.ok || !ACTOS_DE_DATO_APP.includes(d.acto) || typeof d.bandera !== "string") e.push("confirmar.dato_sim:sin-forma");
      else { const x = errorDeToken(d.token, "confirmar.dato_sim"); if (x) e.push(x); }
      if (estado.simulacion) e.push("confirmar.dato_sim:con-simulacion");
    }
    const s = estado.simulacion;
    if (s) {
      e.push(...erroresDeHuecos(s.huecos ?? [], "confirmar.simulacion"));
      if (s.ok) {
        const x = errorDeToken(s.token, "confirmar.simulacion");
        if (x) e.push(x);
        if (!RESPUESTAS_DE_CONFIRMACION.includes(s.respuesta) || typeof s.bandera !== "string" || !s.bandera) e.push("confirmar.simulacion:sin-respuesta");
        for (const k of ["antes", "despues"]) { const y = errorDeFoto(s[k], `confirmar.simulacion.${k}`); if (y) e.push(y); }
        if (!Array.isArray(s.detalle) || !Array.isArray(s.marcas) || !Array.isArray(s.pierde)) e.push("confirmar.simulacion:sin-detalle");
        if (!s.pedido || typeof s.pedido !== "object") e.push("confirmar.simulacion:sin-pedido");
      } else {
        if (!Array.isArray(s.errores) || !s.errores.length) e.push("confirmar.simulacion:rechazo-sin-errores");
        else s.errores.forEach((x, i) => { if (typeof x?.glosa !== "string" || x.glosa.length < 8) e.push(`confirmar.simulacion:error#${i}:sin-glosa`); });
      }
    }
  }
  if (estado.pagina === "ingreso") e.push(...erroresDeIngreso(estado));
  if (estado.pagina === "baja") {
    if (!ENTIDADES_DE_FICHA.includes(estado.entidad)) return [...e, `baja:entidad-desconocida:${estado.entidad}`];
    if (typeof estado.etiqueta !== "string" || !estado.etiqueta) e.push("baja:sin-etiqueta");
    if (estado.accion != null && !ACCIONES_DE_BAJA_APP.includes(estado.accion)) e.push(`baja:accion-desconocida:${estado.accion}`);
    { const x = errorDeOpcionesDeBaja(estado.opciones, "baja"); if (x) e.push(x); }
    const s = estado.simulacion;
    if (s) {
      e.push(...erroresDeHuecos(s.huecos ?? [], "baja.simulacion"));
      if (s.ok) {
        const x = errorDeToken(s.token, "baja.simulacion");
        if (x) e.push(x);
        if (!ACCIONES_DE_BAJA_APP.includes(s.baja)) e.push("baja.simulacion:sin-baja");
        for (const k of ["antes", "despues"]) { const y = errorDeFoto(s[k], `baja.simulacion.${k}`); if (y) e.push(y); }
        if (!Number.isInteger(s.cuentan?.antes) || !Number.isInteger(s.cuentan?.despues)) e.push("baja.simulacion:sin-cuentan");
        if (s.baja === "quitar" && (!s.borra || !Array.isArray(s.borra.marcas))) e.push("baja.simulacion:quitar-sin-borra");
      } else if (!Array.isArray(s.errores) || !s.errores.length) e.push("baja.simulacion:rechazo-sin-errores");
      else s.errores.forEach((x, i) => { if (typeof x?.glosa !== "string" || x.glosa.length < 8) e.push(`baja.simulacion:error#${i}:sin-glosa`); });
    }
  }
  if (estado.pagina === "refinanciar") e.push(...erroresDeRefinanciar(estado));
  if (estado.pagina === "huecos") e.push(...erroresDeHuecosPagina(estado));
  if (estado.pagina === "escenario") e.push(...erroresDeEscenario(estado));
  if (estado.pagina === "ordenarCompras") {
    const c = estado.compras;
    if (!c || !/^\d{4}-(0[1-9]|1[0-2])$/.test(c.mes)) e.push("compras:mes");
    if (c?.cobertura !== null) {
      const a = c?.cobertura;
      if (!a || !Number.isInteger(a.movimientos) || a.movimientos <= 0 || !Number.isInteger(a.por_ordenar)
        || a.por_ordenar < 0 || a.por_ordenar > a.movimientos || !Number.isFinite(a.pct) || a.pct < 0 || a.pct > 100) e.push("compras:cobertura");
    }
    if (c?.grupos !== null && (!Array.isArray(c?.grupos) || c.grupos.some((g) => typeof g.nombre !== "string" || !Number.isInteger(g.n) || g.n <= 0))) e.push("compras:grupos");
  }
  if (estado.pagina === "gasto") e.push(...erroresDeGasto(estado));
  if (estado.pagina === "suscripciones") e.push(...erroresDeRecurrentes(estado));
  if (estado.pagina === "presupuesto") e.push(...erroresDePresupuesto(estado));
  e.push(...erroresDeLimites(estado), ...erroresDeAparatos(estado), ...erroresDeAgentes(estado), ...erroresDeTarjetas(estado), ...erroresDeLinea(estado), ...erroresDeContador(estado));
  if (estado.salud !== undefined) e.push(...erroresDeSalud(estado.salud));
  if (estado.pagina === "novedades") e.push(...erroresDeNovedades(estado.novedades));
  if (estado.pagina === "actividad") {
    if (typeof estado.csv !== "string") e.push("actividad:csv-sin-forma");
    const s = estado.simulacion;
    if (s?.ok) {
      const x = errorDeToken(s.token, "actividad"); if (x) e.push(x);
      if (!esConteo(s.acuse?.filas) || !esConteo(s.acuse?.tarjetas)) e.push("actividad:acuse-sin-forma");
    }
  }
  if (estado.pagina === "saldoHoy") {
    const s = estado.saldo;
    const cuenta = (c) => c && ["tarjeta", "cuenta"].includes(c.entidad) && typeof c.etiqueta === "string";
    if (!s || !Array.isArray(s.cuentas) || !s.cuentas.every(cuenta) || (s.elegida !== null && !cuenta(s.elegida))
      || !s.cuentas.every((c) => Array.isArray(c.esperas) && c.esperas.every((o) => /^\d{4}-\d{2}-\d{2}$/.test(o.fecha)))
      || ![s.nombreBase, s.confirmacionAlcance, s.cobertura].every((v) => typeof v === "string")
      || !Array.isArray(s.tipos) || !s.tipos.every((t) => Array.isArray(t) && t.length === 2 && t.every((x) => typeof x === "string"))
      || !Array.isArray(s.componentes) || !s.componentes.every((c) => typeof c.campo === "string" && typeof c.nombre === "string")
      || !estado.pedido || !Object.values(estado.pedido).every((v) => typeof v === "string")) e.push("saldoHoy:sin-forma");
    const r = s?.resultado;
    if (r) {
      if (!Number.isSafeInteger(r.observacion?.centavos) || !["en-espera", "cambio-neto", "estimacion"].includes(r.puente?.estado)
        || ![r.puente?.neto_centavos, r.puente?.consumo_centavos].every((n) => n === null || Number.isSafeInteger(n))
        || (r.puente?.estado === "estimacion" ? r.puente.consumo_centavos === null : typeof r.glosa !== "string")
        || !Array.isArray(r.componentes) || !cuenta(r.observacion)
        || !/^[A-Z]{3}$/.test(r.observacion.moneda) || !/^\d{4}-\d{2}-\d{2}$/.test(r.observacion.fecha)
        || (r.puente?.estado === "estimacion" && (!Number.isSafeInteger(r.puente.neto_centavos) || r.puente.consumo_centavos < 0
          || !r.componentes.every((c) => typeof c.nombre === "string" && Number.isSafeInteger(r.observacion.componentes?.[c.campo]))))) e.push("saldoHoy:resultado-invalido");
    }
    if (estado.simulacion) { const x = errorDeToken(estado.simulacion.token, "saldoHoy"); if (x) e.push(x); }
  }
  if (estado.pagina === "anotar") {
    const a = estado.anotar;
    const texto = (v) => typeof v === "string";
    const esAnotacion = (x) => x && ["tarjeta", "cuenta", "efectivo"].includes(x.medio) && /^\d{4}-\d{2}-\d{2}$/.test(x.fecha)
      && Number.isSafeInteger(x.centavos) && x.centavos > 0 && /^[A-Z]{3}$/.test(x.moneda) && texto(x.estado) && texto(x.glosa_estado)
      && texto(x.nombre_medio) && texto(x.nombre_categoria) && texto(x.autor);
    if (!a || !Array.isArray(a.medios) || !a.medios.every((m) => texto(m.valor) && texto(m.nombre))
      || !Array.isArray(a.categorias) || !a.categorias.every((c) => texto(c.id) && texto(c.nombre))
      || !Array.isArray(a.vigentes) || !a.vigentes.every((x) => esAnotacion(x) && Number.isSafeInteger(x.id))
      || !Array.isArray(a.estados) || !a.estados.every((x) => texto(x.nombre) && Number.isInteger(x.n) && x.n >= 0)
      || !estado.pedido || !Object.values(estado.pedido).every(texto)) e.push("anotar:sin-forma");
    const r = a?.resultado;
    const observacionCasada = (o) => o && ['Estado de cuenta', 'Actividad CSV', 'Tu anotación'].includes(o.fuente)
      && /^\d{4}-\d{2}-\d{2}$/.test(o.fecha) && Number.isSafeInteger(o.centavos)
      && /^[A-Z]{3}$/.test(o.moneda) && texto(o.concepto) && texto(o.medio);
    const parCasado = (p) => p && texto(p.izquierda) && texto(p.derecha) && p.izquierda !== p.derecha
      && observacionCasada(p.a) && observacionCasada(p.b) && typeof p.vinculada === 'boolean'
      && typeof p.compatible === 'boolean' && texto(p.motivo);
    if (a?.casados !== undefined && (!Array.isArray(a.casados) || !a.casados.every(parCasado))) e.push('anotar:casado-invalido');
    if (estado.revisionCasado && (!parCasado(estado.revisionCasado)
      || !['vincular', 'distintos', 'revertir'].includes(estado.revisionCasado.op)
      || errorDeToken(estado.revisionCasado.token, 'casado'))) e.push('anotar:revision-casado-invalida');
    if (r && (!["anotar", "retirar"].includes(r.op) || !esAnotacion(r.anotacion) || !Array.isArray(r.duplicados) || !r.duplicados.every(esAnotacion))) e.push("anotar:resultado-invalido");
    if (estado.simulacion) { const x = errorDeToken(estado.simulacion.token, "anotar"); if (x) e.push(x); }
  }
  if (estado.pagina === "semana") {
    const s = estado.semana;
    if (!s?.ok || s.foto?.version !== 1 || !s.recomendacion || !Array.isArray(s.reglas) || !s.comparacion || !Array.isArray(s.historia?.revisiones) || !Array.isArray(s.historia?.pendientes)) e.push("semana:sin-forma");
    if (s?.foto) {
      for (const k of ["deuda", "gasto", "tope", "gasto_mes", "tope_mes"]) {
        const c = s.foto[k];
        if (!c || !["medido", "declarado", "derivado", "sin-dato"].includes(c.estado) || (c.estado === "sin-dato" ? c.centavos !== null : !Number.isInteger(c.centavos))) e.push(`semana:${k}-sin-forma`);
      }
      if (!Array.isArray(s.foto.agenda?.eventos) || !Array.isArray(s.foto.agenda?.sin_fecha) || !["confiable", "sin-datos", "no-confiable"].includes(s.foto.agenda?.compuerta?.estado)) e.push("semana:agenda-sin-forma");
    }
    const sim = estado.simulacion;
    if (sim?.ok) { const x = errorDeToken(sim.token, "semana"); if (x) e.push(x); }
  }
  if (estado.pagina === "tablero") {
    // El tablero llega YA DIBUJADO: lo arma el despacho, el único
    // sitio que importa la vista del tablero. Acá sólo se exige que haya algo que envolver.
    if (typeof estado.cuerpo !== "string" || !estado.cuerpo) e.push("tablero-sin-cuerpo");
    // Su cabeza (recibo 0357) llega igual de dibujada: la ceja y el selector, como texto.
    for (const k of ["ceja", "lado", "decidir"]) if (estado[k] != null && typeof estado[k] !== "string") e.push(`tablero-${k}-sin-forma`);
    if (estado.remoto != null && typeof estado.remoto !== "boolean") e.push("tablero-remoto-sin-forma");
    // Fijar el nivel (D-9): la simulación trae su token, el nivel y el antes/después; o sus errores.
    const s = estado.nivel;
    if (s != null) {
      if (typeof s.ok !== "boolean") e.push("tablero.nivel:sin-ok");
      else if (s.ok) {
        const x = errorDeToken(s.token, "tablero.nivel");
        if (x) e.push(x);
        if (!NIVELES_FIJABLES.includes(s.nivel)) e.push(`tablero.nivel:nivel-desconocido:${s.nivel}`);
        for (const k of ["antes", "despues"]) {
          const f = s[k];
          if (!f?.nivel || typeof f.nivel.fuente !== "string" || !f.a_deuda || !f.libre_en) e.push(`tablero.nivel.${k}:sin-forma`);
        }
      } else {
        e.push(...erroresDeHuecos(s.huecos ?? [], "tablero.nivel"));
        if (!Array.isArray(s.errores) || !s.errores.length) e.push("tablero.nivel:rechazo-sin-errores");
        else s.errores.forEach((g, i) => { if (typeof g !== "string" || g.length < 8) e.push(`tablero.nivel:error#${i}:sin-glosa`); });
      }
    }
  }
  return e;
}
