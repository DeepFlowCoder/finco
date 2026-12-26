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
import { RUTAS_APARATOS, HUECOS_APARATOS, erroresDeAparatos } from "./contrato-aparatos.mjs";
import { RUTAS_AGENTES, HUECOS_AGENTES, erroresDeAgentes } from "./contrato-agentes.mjs";
import { RUTAS_CONTADOR, erroresDeContador } from "./contrato-contador.mjs";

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
  apagar: "/apagar", montos: "/montos", ...RUTAS_APARATOS, ...RUTAS_AGENTES, ...RUTAS_CONTADOR,
});

/**
 * A DÓNDE LLEVA `/entrar`. La app abre en el TABLERO DEL HOGAR (decisión del capitán 2026-10-08,
 * recibo 0303): es lo que se mira cada día; las tareas de la portada quedan a un enlace. La lista es
 * CERRADA: `/entrar?ruta=` jamás redirige a una ruta que no esté acá (un destino desconocido cae al
 * tablero), así la URL de entrada no puede llevar a ningún otro lado.
 */
export const RUTA_DE_ENTRADA = RUTAS.tablero;
export const PASO_CONFIRMAR_UN_DATO = `${RUTAS.registro}#confirmar-un-dato`; // el paso vive dentro de Tu registro (FIC-100)
export const RUTAS_DE_ENTRADA = Object.freeze([RUTAS.tablero, RUTAS.portada, PASO_CONFIRMAR_UN_DATO]);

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
export const PAGINAS = Object.freeze(["ingreso", "contador", "ordenarCompras", "portada", "historial", "grupos", "cola", "etiquetas", "propuestas", "asesor-propuestas", "vivienda", "reglas", "aplicar", "corregir", "estados", "tablero", "pagos", "registro", "ficha", "baja", "refinanciar", "huecos", "escenario", "gasto", "suscripciones", "presupuesto", "novedades", "aparatos", "semana", "cfo", "actividad", "saldoHoy", "anotar", "confirmar", "buscar", "rechazo", "apagada"]);

// A2: vocabularios de la proyección pura; una prueba exige identidad con historial-cambios.
export const CAMPOS_DE_HISTORIAL = Object.freeze({
  accion: ["editar", "retirar", "reactivar", "quitar", "marcar", "verificar", "categorizar", "cargar", "ordenar", "guardar", "otro"],
  entidad: ["tarjeta", "prestamo", "cuenta", "ingreso", "prestacion", "gasto_fijo", "evento", "meta", "seguro", "regla", "etiqueta", "modelo", "documento", "pago", "declaracion", "categorizacion", "semana", "actividad", "comentario", "suscripcion", "sin-registro"],
  quien: ["titular", "pareja", "cfo", "otra", "sin-registro"],
  dispositivo: ["mac", "telefono", "laptop", "otro", "sin-registro"],
  via: ["terminal", "app-local", "hogar", "sin-registro"],
  resultado: ["guardado", "sin-cambios", "cambios-con-error", "rechazado", "sin-detalle"],
});

/**
 * LO PENDIENTE DE APLICAR (D9): los estados y los archivos de `lib/categorizacion-aplicado.mjs`
 * (`ESTADOS_DE_APLICADO`, `ARCHIVOS_APLICADOS`; un test los cruza: acá se repiten porque este módulo
 * no importa nada). Los LADOS de una regla local son los de `categorizacion-local.mjs`.
 */
export const ESTADOS_DE_APLICADO_APP = Object.freeze(["al-dia", "pendiente", "sin-registro", "registro-invalido"]);
export const ARCHIVOS_APLICADOS_APP = Object.freeze(["local", "store", "taxonomia"]);
export const LADOS_DE_REGLA = Object.freeze(["cargo", "abono", "ambos"]);

/**
 * «Armar escenario»: los órdenes, las direcciones de una diferencia y las variables que se mueven.
 * Los MISMOS de `escenario.mjs` (un test los cruza; acá se repiten porque este módulo no importa nada).
 */
export const ORDENES_DE_ESCENARIO_APP = Object.freeze(["recomendado", "manual"]);
export const DIRECCIONES_DE_MESES = Object.freeze(["antes", "despues", "igual"]);
export const DIRECCIONES_DE_INTERES = Object.freeze(["menos", "mas", "igual"]);
export const VARIABLES_DE_ESCENARIO = Object.freeze(["nivel", "pct_mixto", "pct_sincat", "recortes", "bajas", "plazo", "extra", "colchon", "extraordinarios", "orden"]);

/**
 * «Confirmar un dato»: los PASOS de su página (el documento, el renglón y la simulación; la lista vive en Tu registro),
 * las tres VÍAS de cierre (las de `planDeHuecos`) y los estados de la confianza de un panel (`ESTADOS_DE_CONFIANZA`).
 * Repetidos acá porque este módulo no importa nada; un test los cruza.
 */
export const PASOS_DE_HUECOS = Object.freeze(["documento", "candidatos", "simulacion"]);
export const VIAS_DE_HUECO = Object.freeze(["atestiguar", "teclear", "señalar"]);
export const ESTADOS_DE_PANEL = Object.freeze(["confiable", "sin-datos", "no-confiable"]);

/**
 * «Tu registro» y la ficha: las cosas que tienen ficha y los dos modos de abrirla. Los MISMOS
 * vocabularios del acto (`ENTIDADES_DE_REGISTRO`, `MODOS` de `acciones/registro.mjs`; un test los
 * cruza: acá se repiten porque este módulo no importa nada). Los ESTADOS de un origen son los de
 * `estadoDeCampo` (`verificacion.mjs`).
 */
export const ENTIDADES_DE_FICHA = Object.freeze(["tarjeta", "prestamo", "cuenta"]);
export const MODOS_DE_FICHA = Object.freeze(["alta", "editar"]);
export { ETAPAS_DE_PUESTA, VIAS_DE_PUESTA } from "./contrato-puesta.mjs";
const esClave = (k) => typeof k === "string" && /^p-[a-f0-9]{64}$/.test(k);

export const ESTADOS_DE_ORIGEN = Object.freeze(["verificado", "vencido", "solo-declarado", "nunca-verificado"]);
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
/** P2: los vocabularios cerrados del juez manual (`correccion-manual.mjs`). */
export const CAUSAS_DE_CORRECCION_APP = Object.freeze(["fila-ausente", "importe-mal-leido", "fecha-mal-leida", "sin-asercion", "direccion-mal-leida"]);
export const COMPONENTES_DE_ASERCION_APP = Object.freeze(["cargos", "pagos", "saldo_anterior", "saldo_cierre", "saldo_a_meses"]);
export const BASES_DE_LECTURA_APP = Object.freeze(["produccion", "refuerzo"]);
/** I3: los vocabularios cerrados de la revisión en espera (`revision-documento.mjs`; un test los cruza). */
export const ESTADOS_DE_REVISION_APP = Object.freeze(["en-revision", "pausada"]);
export const INTENTOS_DE_REVISION_APP = Object.freeze(["sin-probar", "no-cierra", "cierra", "rechazo-al-escribir"]);
export const CAMBIOS_DE_LECTURA_APP = Object.freeze(["documento", "lectura", "base"]);
/**
 * P4: las dos vías del plan de carga (`VIAS` de `plan-de-carga.mjs`, `VIAS_DE_CARGA` de
 * `acciones/cargar.mjs`; un test las cruza). Desde el recibo 0429 la pantalla no ofrece elegir la
 * resolución del OCR: va la del perfil, como en «Tus estados de cuenta». Y los vocabularios de sus
 * renglones: los cuatro estados (`ESTADOS_DE_FILA` de `filas-de-carga.mjs`), de dónde sale un «no se
 * pudo» y la verificación de lo que entró (`VERIFICACIONES_DE_INGESTA` de `acuse-ingesta.mjs`); un
 * test los cruza.
 */
export const VIAS_DE_CARGA_APP = Object.freeze(["pegar", "ocr"]);
export const ESTADOS_DE_FILA_APP = Object.freeze(["cargando", "no-se-pudo", "listo", "cargado"]);
export const ORIGENES_DE_NO_SE_PUDO_APP = Object.freeze(["plan", "carga"]);
export const VERIFICACIONES_APP = Object.freeze(["explicable", "sin-verificar", "cuadra"]);

/**
 * LAS CLASES DE HUECO, cerradas. Son las negativas de las acciones (`GLOSAS_DE_ACCION`, un test lo
 * cruza) más las que nacen en el despacho o en el portero, más `robo` (el hueco que pide el segundo
 * «sí»). Una clase que no está acá no se puede dibujar.
 */
export const CLASES_DE_HUECO = Object.freeze([
  "historial-ilegible",
  "semana-ilegible", "revision-no-esta", "respuesta-invalida", "semana-rechazo", "cfo-no-deshecho", "export-invalido", "actividad-rechazo",
  // de las acciones (lib/acciones/comun.mjs, GLOSAS_DE_ACCION)
  "csv-no-resuelve", "sin-cuadrar-sin-motivo", "sin-cuadrar-no-aplica", "simulacion-caducada", "ingreso-rechazado", "ingreso-rechazado-por-la-puerta", "escritura-en-curso", "libro-mas-nuevo-que-el-codigo", "falta-segundo-si", "plan-invalido", "grupo-cambio", "fila-no-esta",
  "no-partible", "sin-regla", "regla-invalida", "no-guardada", "no-resuelve", "sin-vivienda",
  "mes-ya-no-ambiguo", "mes-no-solo-transferencia", "regla-fuera-de-rango", "nada-que-quitar",
  "total-invalido", "tolerancia-invalida", "importe-invalido", "sin-debito", "sin-carpetas",
  "sin-participantes", "participante-requerido", "participante-inexistente",
  "categoria-desconocida", "lado-invalido", "convencion-invalida", "mes-invalido", "ventana-al-reves",
  "acota-sin-marcar", "marcar-y-vivienda", "marcar-destino-invalido", "marcar-rechazado",
  "etiqueta-invalida", "limite-invalido",
  "propuesta-cambio",
  "tiempo-agotado", "acuse-ilegible", "categorizar-rechazo", "ingesta-rechazo",
  "recorte-fallido", "modo-desconocido", "fila-sin-huella", "csv-vacio", "csv-no-resuelve",
  "revision-cambio", "revision-de-otra-lectura", "revision-documento-no-esta", "revisiones-ilegibles", ...HUECOS_APARATOS, ...HUECOS_AGENTES,
  "no-es-multipart", "multipart-ilegible", "lote-muy-grande", "sin-archivos", "nada-que-incorporar",
  "ordenar-rechazo", "nada-que-mover", "plan-ilegible", "nada-que-cargar", "cargar-no-esta", "carga-en-curso", "corte-invalido",
  "modelo-ilegible", "deuda-cambio", "pago-rechazado", "monto-sin-dato", "marca-duplicada", "marca-cambio",
  "recurrente-cambio", "recurrentes-ilegibles", "etiquetas-ilegibles",
  "registro-rechazado", "marca-no-escrita",
  "resolucion-caducada", "solicitud-ya-pedida", "dato-no-resoluble", "acto-invalido",
  "baja-rechazada", "baja-rechazo", "quitar-borra",
  "refinanciamiento-rechazado", "refinanciamiento-incompleto", "deshacer-incompleto",
  "sin-modelo", "huecos-ilegible", "hueco-no-esta-abierto", "via-cambio", "via-desconocida", "identidad-incompleta",
  "senalar-sin-documento", "senalar-sin-huella", "documento-cambio", "documento-ilegible",
  "documento-sin-lectura", "mes-sin-nada-que-cargar", "archivo-fuera-de-la-carpeta", "cierre-rechazado", "cierre-fallido",
  "campo-no-buscable", "sin-estado-cargado", "sin-ancla", "lectura-dudosa-no-confirmada",
  "nivel-rechazado", "nivel-rechazo",
  "escenario-rechazado", "escenario-rechazo",
  "limite-rechazado", "limite-rechazo",
  "propuesta-inexistente", "propuesta-ilegible", "propuesta-invalida", "propuesta-alterada", "sin-clave",
  "propuesta-no-pendiente", "propuesta-caducada", "sin-puerta", "cifra-vacia", "puerta-rechazo",
  // del acto «registro» (lib/acciones/registro.mjs, GLOSAS_DE_REGISTRO): la ficha que se pidió ya no está
  "ficha-no-esta", "registro-sin-store",
  // del plan simulado
  "robo",
  // del despacho (glosas en `GLOSAS_DEL_DESPACHO`, app.mjs)
  "respuesta-rechazada", "sin-respuestas", "categoria-fuera-del-menu", "cola-desconocida",
  "peticion-incompleta", "montos-sin-lugar", "montos-no-guardado", "insumos-invalidos", "ruta-inexistente", "metodo-no-admitido",
  "tablero-ilegible", "registro-ilegible", "escenario-ilegible", "gasto-ilegible",
]);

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

/** Una fila que se muestra: los VALORES van a la pantalla del capitán (D2), con su procedencia. */
const CLAVES_DE_FILA = ["fecha", "hora", "monto_centavos", "descripcion", "institucion", "categoria", "origen"];

function errorDeFila(f, donde) {
  if (!f || typeof f !== "object") return `${donde}:fila-no-objeto`;
  for (const k of CLAVES_DE_FILA) if (!Object.hasOwn(f, k)) return `${donde}:fila-sin-${k}`;
  if (!Number.isInteger(f.monto_centavos)) return `${donde}:monto-no-entero`;
  if (f.hora !== null && typeof f.hora !== "string") return `${donde}:hora-ni-texto-ni-null`;
  return null;
}

function erroresDeHuecos(huecos, donde) {
  if (!Array.isArray(huecos)) return [`${donde}:huecos-no-lista`];
  const e = [];
  for (const h of huecos) {
    if (!h || !CLASES_DE_HUECO.includes(h.clase)) e.push(`${donde}:clase-desconocida:${h?.clase}`);
    else if (typeof h.glosa !== "string" || h.glosa.length < 8) e.push(`${donde}:hueco-sin-glosa:${h.clase}`);
  }
  return e;
}

/** Un formulario que ESCRIBE: lleva su token (sha256 hex) o no existe. */
function errorDeToken(t, donde) {
  return typeof t === "string" && /^[0-9a-f]{64}$/.test(t) ? null : `${donde}:sin-token`;
}

/**
 * La SUGERENCIA de la memoria en la tarjeta de un grupo (D1). FAIL-CLOSED: si viene, su categoría
 * TIENE que estar en el menú del grupo (si no, la página no se dibuja — una sugerencia que no se
 * puede elegir es una puerta falsa). El despacho ya la apaga cuando no está en el menú; esta guarda
 * caza al que la emita mal.
 */
function errorDeSugerencia(s, menu, donde) {
  if (s == null) return null;
  if (typeof s !== "object" || Array.isArray(s)) return `${donde}:sugerencia-no-objeto`;
  if (typeof s.categoria !== "string" || !s.categoria) return `${donde}:sugerencia-sin-categoria`;
  if (!Array.isArray(menu) || !menu.some((m) => m && m.id === s.categoria)) return `${donde}:sugerencia-fuera-del-menu`;
  if (typeof s.similitud !== "number" || !Number.isFinite(s.similitud)) return `${donde}:sugerencia-sin-similitud`;
  if (!Number.isInteger(s.vecinos)) return `${donde}:sugerencia-sin-vecinos`;
  if (!Number.isInteger(s.delCapitan)) return `${donde}:sugerencia-sin-del-capitan`;
  return null;
}

/**
 * UNA PROPUESTA de generalización (paso 5, D2). FAIL-CLOSED: lo que la vista dibuja TIENE que
 * venir con su identidad, su tipo y su texto; una simulación que vino trae su token o no se dibuja
 * el botón de guardar.
 */
function errorDePropuesta(p, donde) {
  if (!p || typeof p !== "object" || Array.isArray(p)) return `${donde}:propuesta-no-objeto`;
  if (typeof p.id !== "string" || !p.id) return `${donde}:propuesta-sin-id`;
  if (p.tipo !== "ampliar" && p.tipo !== "convertir") return `${donde}:propuesta-tipo-desconocido:${p?.tipo}`;
  if (typeof p.categoria !== "string" || !p.categoria) return `${donde}:propuesta-sin-categoria`;
  if (typeof p.texto !== "string" || !p.texto) return `${donde}:propuesta-sin-texto`;
  if (!Number.isInteger(p.filas)) return `${donde}:propuesta-sin-filas`;
  if (p.tipo === "ampliar") {
    if (typeof p.institucion !== "string" || !p.institucion) return `${donde}:propuesta-sin-institucion`;
    const s = p.sugerencia ?? null;
    if (s != null) {
      if (typeof s !== "object" || typeof s.categoria !== "string" || !Number.isFinite(s.similitud) || !Number.isInteger(s.vecinos) || !Number.isInteger(s.delCapitan)) {
        return `${donde}:propuesta-sugerencia-incompleta`;
      }
    }
  } else if (!Array.isArray(p.instituciones)) {
    return `${donde}:propuesta-sin-instituciones`;
  }
  if (p.simulacion) {
    const s = p.simulacion;
    if (typeof s.ok !== "boolean") return `${donde}:simulacion-sin-ok`;
    const huecos = erroresDeHuecos(s.huecos ?? [], `${donde}.simulacion`);
    if (huecos.length) return huecos[0];
    if (s.ok) { const x = errorDeToken(s.token, `${donde}.simulacion`); if (x) return x; }
  }
  return null;
}

/** Una propuesta del ASESOR; la cifra sólo aparece en la simulación que el capitán ve. */
function erroresDePropuestasAsesor(estado) {
  const e = [];
  if (!Array.isArray(estado.propuestas)) return ["asesor-propuestas:no-lista"];
  estado.propuestas.forEach((p, i) => {
    const d = `asesor-propuestas#${i}`;
    if (typeof p?.id !== "string" || typeof p?.ok !== "boolean") e.push(`${d}:forma`);
    if (p?.ok && (typeof p.pregunta !== "string" || typeof p.estado !== "string" || !Array.isArray(p.cifras))) e.push(`${d}:contenido`);
    if (!p?.ok && typeof p?.motivo !== "string") e.push(`${d}:sin-motivo`);
  });
  const j = estado.junta;
  if (j != null && (typeof j.nombre !== "string" || typeof j.instrucciones !== "string" || !Number.isInteger(j.sobres))) e.push("asesor-propuestas.junta:forma");
  const s = estado.simulacion;
  if (s != null) {
    if (typeof s.ok !== "boolean" || typeof s.id !== "string") e.push("asesor-propuestas.simulacion:forma");
    else if (s.ok) { const x = errorDeToken(s.token, "asesor-propuestas.simulacion"); if (x) e.push(x); }
  }
  return e;
}

/** Un campo de una ficha, como lo dibuja la vista: su bandera, su valor y su origen (o null). */
function errorDeCampo(c, donde) {
  if (!c || typeof c !== "object") return `${donde}:campo-no-objeto`;
  if (typeof c.bandera !== "string" || !c.bandera) return `${donde}:campo-sin-bandera`;
  if (typeof c.verificable !== "boolean" || typeof c.importe !== "boolean" || typeof c.pide !== "boolean") return `${donde}:campo-sin-forma:${c.bandera}`;
  if (c.verificable && (!Array.isArray(c.fuentes) || !c.fuentes.length)) return `${donde}:verificable-sin-papeles:${c.bandera}`;
  if (c.origen != null && !ESTADOS_DE_ORIGEN.includes(c.origen.estado)) return `${donde}:origen-desconocido:${c.bandera}`;
  if (c.importe && c.valor != null && !Number.isInteger(c.valor)) return `${donde}:importe-no-entero:${c.bandera}`;
  if (c.dato != null) {
    if (!ESTADOS_DE_DATO_APP.includes(c.dato.estado)) return `${donde}:dato-estado-desconocido:${c.bandera}`;
    for (const k of ["seleccion", "contra", "base", "confirma"]) {
      const o = c.dato[k];
      if (o != null && (!Number.isSafeInteger(o.id) || !CANALES_DE_DATO_APP.includes(o.canal))) return `${donde}:dato-observacion-sin-forma:${c.bandera}`;
    }
    if (c.dato.estado === "diferencia" && (!c.dato.seleccion || !c.dato.contra)) return `${donde}:diferencia-sin-par:${c.bandera}`;
  }
  return null;
}
/** I5: los vocabularios cerrados de un dato entre fuentes (`dato-resolucion.mjs`; un test los cruza). */
export const ESTADOS_DE_DATO_APP = Object.freeze(["sin-observaciones", "documento", "declarada", "confirmada", "ajuste", "diferencia", "en-revision"]);
export const CANALES_DE_DATO_APP = Object.freeze(["documento", "usuario", "no-documentado"]);
export const ACTOS_DE_DATO_APP = Object.freeze(["usar-documento", "mantener-respuesta", "solicitar"]);
/** PP7: los vocabularios cerrados del paso «confirmar» (los cruza un test con `paso-confirmar.mjs`). */
export const TIPOS_DE_TARJETA_CONFIRMACION = Object.freeze(["diferencia", "vacia", "valor", "tarea"]);
export const FORMAS_DE_TARJETA_CONFIRMACION = Object.freeze(["importe", "pct", "dia", "num", "texto"]);
export const PASOS_DE_CUENTA_APP = Object.freeze(["estados", "saldo-hoy", "confirmar"]);
export const RESPUESTAS_DE_CONFIRMACION = Object.freeze(["si", "cambio"]);
/** D4: los pasos de «Búscalo en tu estado» y lo que se busca (lo cruza un test con el acto). */
export const PASOS_DE_BUSCAR = Object.freeze(["renglones", "sin-renglones", "simulacion"]);
export const CAMPOS_DE_BUSCAR_APP = Object.freeze(["pago_minimo"]);

/** Una tarjeta del paso «confirmar» (PP7): su tipo cerrado, su clave de pendiente y su forma. */
function errorDeTarjetaConfirmar(t, donde) {
  if (!t || typeof t !== "object") return `${donde}:no-objeto`;
  if (!TIPOS_DE_TARJETA_CONFIRMACION.includes(t.tipo)) return `${donde}:tipo-desconocido:${t.tipo}`;
  if (!esClave(t.clave)) return `${donde}:sin-clave`;
  // P5 (recibo 0425): contestado y esperando papel: un booleano, y el papel que lo confirmaría sin cifras.
  if (t.espera_papel != null && typeof t.espera_papel !== "boolean") return `${donde}:espera-sin-forma`;
  if (t.papel != null && (!Array.isArray(t.papel.fuentes) || t.papel.fuentes.some((f) => typeof f !== "string") || (t.papel.periodo != null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(t.papel.periodo)))) return `${donde}:papel-sin-forma`;
  if (t.tipo === "tarea") {
    const x = t.tarea;
    if (!x || typeof x.entidad !== "string" || typeof x.etiqueta !== "string" || typeof x.clase !== "string" || typeof x.via !== "string") return `${donde}:tarea-sin-forma`;
    return null;
  }
  if (typeof t.bandera !== "string" || !t.bandera || typeof t.campo !== "string" || !t.campo) return `${donde}:sin-campo`;
  if (typeof t.importe !== "boolean" || typeof t.verificable !== "boolean" || typeof t.si !== "boolean") return `${donde}:sin-forma`;
  if (!FORMAS_DE_TARJETA_CONFIRMACION.includes(t.forma)) return `${donde}:forma-desconocida:${t.forma}`;
  if (!Array.isArray(t.fuentes) || t.fuentes.some((f) => typeof f?.id !== "string" || typeof f?.con_fecha !== "boolean")) return `${donde}:fuentes-sin-forma`;
  if (t.importe && t.valor != null && !Number.isInteger(t.valor)) return `${donde}:importe-no-entero`;
  if (t.origen != null && !ESTADOS_DE_ORIGEN.includes(t.origen.estado)) return `${donde}:origen-desconocido`;
  if (t.tipo === "diferencia") {
    const d = t.diferencia;
    if (!d?.documento || !d?.respuesta) return `${donde}:diferencia-sin-par`;
    for (const k of ["documento", "respuesta"]) {
      const o = d[k];
      if (!Number.isSafeInteger(o?.id) || !CANALES_DE_DATO_APP.includes(o?.canal)) return `${donde}:diferencia-obs-sin-forma:${k}`;
    }
  } else if (t.diferencia != null) return `${donde}:diferencia-de-mas`;
  return null;
}

/** El conteo de una ficha o del registro: enteros ≥ 0, y el total es la suma. */
function errorDeConteo(c, donde) {
  const ks = ["papel", "palabra", "sin_papel", "falta", "total"];
  if (!c || ks.some((k) => !Number.isInteger(c[k]) || c[k] < 0)) return `${donde}:conteo-sin-forma`;
  if (c.total !== c.papel + c.palabra + c.sin_papel + c.falta) return `${donde}:conteo-no-suma`;
  return null;
}

/** La foto de lo que el tablero diría (`fotoDelRegistro`): lo que «Antes de guardar» compara. */
function errorDeFoto(f, donde) {
  if (!f || typeof f !== "object") return `${donde}:foto-no-objeto`;
  if (!f.deuda_total || (f.deuda_total.centavos !== null && !Number.isInteger(f.deuda_total.centavos))) return `${donde}:foto-sin-deuda`;
  if (!f.libre_en || !f.pide || !Number.isInteger(f.pide.n) || !Array.isArray(f.prestamos_sin_fecha) || !f.orden || !Array.isArray(f.orden.filas)) return `${donde}:foto-sin-forma`;
  return null;
}

/** Lo que una cosa ofrece para darse de baja (`opciones` del acto `baja`): con su juicio, o por qué no tiene. */
function errorDeOpcionesDeBaja(o, donde) {
  if (!o || typeof o !== "object" || typeof o.baja !== "boolean") return `${donde}:baja-sin-forma`;
  if (!o.baja) return typeof o.glosa === "string" && o.glosa.length >= 8 ? null : `${donde}:baja-sin-glosa`;
  const juicios = o.retirada ? ["reactivar"] : ["retirar", "quitar"];
  for (const k of juicios) {
    const j = o[k];
    if (!j || typeof j.ok !== "boolean") return `${donde}:baja-sin-${k}`;
    if (!j.ok && (typeof j.glosa !== "string" || j.glosa.length < 8)) return `${donde}:baja-${k}-sin-glosa`;
  }
  return null;
}

/** Un dato por verificar, como lo dibuja la vista: su identidad entera, su vía y su estado. */
function errorDeDatoPorVerificar(h, donde) {
  if (!h || typeof h !== "object") return `${donde}:no-objeto`;
  for (const k of ["entidad", "etiqueta", "campo", "bandera"]) if (typeof h[k] !== "string" || !h[k]) return `${donde}:sin-${k}`;
  if (!VIAS_DE_HUECO.includes(h.via)) return `${donde}:via-desconocida:${h.via}`;
  if (!ESTADOS_DE_ORIGEN.includes(h.estado)) return `${donde}:estado-desconocido:${h.estado}`;
  if (!Array.isArray(h.tableros) || !Array.isArray(h.fuentes)) return `${donde}:sin-forma`;
  if (h.valor != null && typeof h.valor !== "string") return `${donde}:valor-no-texto`;
  return null;
}

/** Un monto que se muestra: centavos enteros o `null` (un hueco no es cero). */
const centavosONull = (c) => c === null || Number.isInteger(c);

/** La foto de un refinanciamiento (antes o después): deudas por cuenta y por clase, lo exigido y lo que queda. */
function errorDeFotoDeCambio(f, donde) {
  if (!f || typeof f !== "object") return `${donde}:sin-foto`;
  if (!Array.isArray(f.tarjetas) || !f.tarjetas.every((t) => typeof t?.etiqueta === "string" && centavosONull(t.deuda_centavos))) return `${donde}:tarjetas-sin-forma`;
  if (f.prestamo !== null && (typeof f.prestamo?.etiqueta !== "string" || !centavosONull(f.prestamo.deuda_centavos) || !centavosONull(f.prestamo.mensualidad_centavos))) return `${donde}:prestamo-sin-forma`;
  for (const k of ["deuda_tarjetas_centavos", "deuda_prestamos_centavos", "deuda_total_centavos", "exigido_mes_centavos", "queda_mes_centavos"]) if (!centavosONull(f[k])) return `${donde}:${k}-sin-forma`;
  return null;
}

/** Los errores de una simulación que se negó: cada uno con su glosa legible. */
function erroresDeRechazo(s, donde) {
  if (!Array.isArray(s.errores) || !s.errores.length) return [`${donde}:rechazo-sin-errores`];
  return s.errores.flatMap((x, i) => (typeof x?.glosa !== "string" || x.glosa.length < 8 ? [`${donde}:error#${i}:sin-glosa`] : []));
}

/**
 * «Registrar un refinanciamiento» (recibo 0402): las tarjetas vivas con su deuda, los
 * refinanciamientos registrados (agrupados por préstamo), lo tecleado y las dos simulaciones
 * (registrar · deshacer), cada una con su token y su antes/después, o sus errores glosados.
 */
function erroresDeRefinanciar(estado) {
  const e = [];
  if (!Array.isArray(estado.tarjetas) || !estado.tarjetas.every((t) => typeof t?.etiqueta === "string" && t.etiqueta && centavosONull(t.deuda_centavos))) e.push("refinanciar:tarjetas-sin-forma");
  if (!Array.isArray(estado.refinanciamientos)) e.push("refinanciar:refinanciamientos-no-lista");
  else estado.refinanciamientos.forEach((g, i) => {
    if (typeof g?.prestamo !== "string" || !g.prestamo || typeof g.vivo !== "boolean" || !Array.isArray(g.fechas) || !Number.isInteger(g.liquidado_centavos)
      || !Array.isArray(g.tarjetas) || !g.tarjetas.length || !g.tarjetas.every((t) => typeof t?.etiqueta === "string" && centavosONull(t.centavos) && typeof t.glosa === "string")) e.push(`refinanciar:refinanciamiento#${i}:sin-forma`);
  });
  if (estado.formulario != null && (typeof estado.formulario !== "object" || typeof estado.formulario.prestamo !== "object" || !Array.isArray(estado.formulario.tarjetas))) e.push("refinanciar:formulario-sin-forma");
  for (const k of ["simulacion", "deshacer"]) {
    const s = estado[k];
    if (s == null) continue;
    const donde = `refinanciar.${k}`;
    e.push(...erroresDeHuecos(s.huecos ?? [], donde));
    if (s.ok === true) {
      const t = errorDeToken(s.token, donde); if (t) e.push(t);
      if (typeof s.etiqueta !== "string" || !s.etiqueta) e.push(`${donde}:sin-etiqueta`);
      for (const f of ["antes", "despues"]) { const x = errorDeFotoDeCambio(s[f], `${donde}.${f}`); if (x) e.push(x); }
      if (k === "simulacion" && (!Array.isArray(s.liquidaciones) || !s.liquidaciones.length || !s.liquidaciones.every((l) => typeof l?.etiqueta === "string" && Number.isInteger(l.centavos))
        || !Number.isInteger(s.liquidado_centavos) || !Number.isInteger(s.resto_centavos))) e.push(`${donde}:liquidaciones-sin-forma`);
    } else if (s.ok === false) e.push(...erroresDeRechazo(s, donde));
    else e.push(`${donde}:sin-ok`);
  }
  return e;
}

/** La lista de «Confirmar un dato» (dentro de Tu registro): sus grupos, la confianza por panel y lo verificado. */
function erroresDeListaDeHuecos(l) {
  const e = [];
  if (!l || typeof l !== "object") return ["huecos:sin-lista"];
  if (!Array.isArray(l.grupos)) e.push("huecos:grupos-no-lista");
  else l.grupos.forEach((g, i) => {
    if (!Array.isArray(g?.huecos) || !g.huecos.length) e.push(`huecos:grupo#${i}:vacio`);
    else g.huecos.forEach((h, j) => { const x = errorDeDatoPorVerificar(h, `huecos:grupo#${i}.dato#${j}`); if (x) e.push(x); });
  });
  if (!Array.isArray(l.confianza)) e.push("huecos:confianza-no-lista");
  else l.confianza.forEach((c, i) => { if (typeof c?.salida !== "string" || !ESTADOS_DE_PANEL.includes(c?.estado)) e.push(`huecos:panel#${i}:forma`); });
  for (const k of ["verificados", "total", "huecos"]) if (!Number.isInteger(l.resumen?.[k])) e.push(`huecos:resumen-sin-${k}`);
  if (!Array.isArray(l.verificados) || !Array.isArray(l.retiradas)) e.push("huecos:sin-verificados-o-retiradas");
  if (!l.grupos?.length && !l.sin_modelo && !l.vacio) e.push("huecos:lista-vacia-sin-cara");
  return e;
}

function erroresDeHuecosPagina(estado) {
  const e = [];
  if (!PASOS_DE_HUECOS.includes(estado.paso)) return [`huecos:paso-desconocido:${estado.paso}`];
  if (typeof estado.tablero !== "string") e.push("huecos:sin-tablero");
  { const x = errorDeDatoPorVerificar(estado.hueco, "huecos:dato"); if (x) e.push(x); }
  if (estado.paso === "documento" && !Array.isArray(estado.documento?.archivos)) e.push("huecos:documento-sin-archivos");
  if (estado.paso === "candidatos") {
    const c = estado.candidatos;
    if (!c || !Array.isArray(c.lista)) e.push("huecos:candidatos-no-lista");
    else c.lista.forEach((x, i) => { if (!Number.isInteger(x?.indice) || typeof x?.valor !== "string") e.push(`huecos:candidato#${i}:forma`); });
  }
  if (estado.paso === "simulacion") {
    const s = estado.simulacion;
    if (!s || typeof s.ok !== "boolean") return [...e, "huecos:sin-simulacion"];
    if (s.ok) {
      const x = errorDeToken(s.token, "huecos.simulacion");
      if (x) e.push(x);
      if (!s.pedido || typeof s.pedido !== "object") e.push("huecos.simulacion:sin-pedido");
      if (!s.antes || !s.despues) e.push("huecos.simulacion:sin-antes-o-despues");
    } else if (!Array.isArray(s.errores) || !s.errores.length) e.push("huecos.simulacion:rechazo-sin-errores");
    else s.errores.forEach((x, i) => { if (typeof x?.glosa !== "string" || x.glosa.length < 8) e.push(`huecos.simulacion:error#${i}:sin-glosa`); });
  }
  return e;
}

/**
 * «Tu gasto»: las fugas, las palabras de una diferencia contra tu promedio y las cubetas. Las MISMAS
 * de `gasto-modelo.mjs` (un test las cruza; acá se repiten porque este módulo no importa nada).
 */
export const CLASES_DE_FUGA_APP = Object.freeze(["nuevo", "posible-doble", "msi-nueva"]);
export const DIRECCIONES_DE_GASTO = Object.freeze(["arriba", "abajo", "igual"]);
export const CUBETAS_DE_GASTO = Object.freeze(["necesario", "discrecional", "mixto", "deuda", "sin-categoria"]);
// «Explorar» (D-GASTO 2026-11-11): el periodo, los hábitos y a qué gráfica enlaza cada uno. Las
// MISMAS de `gasto-modelo.mjs` (un test las cruza; acá se repiten porque este módulo no importa nada).
export const TIPOS_DE_PERIODO_APP = Object.freeze(["mes", "semana", "rango"]);
export const CLASES_DE_HABITO_APP = Object.freeze(["dia-caro", "tendencia-tres-meses", "disparo-tras-pago", "concentracion-comercio", "sin-categoria-alta"]);
export const GRAFICAS_DE_HABITO_APP = Object.freeze(["ritmo", "tendencia", "detalle", "categorias"]);

/**
 * «Tu gasto». FAIL-CLOSED: cada bloque llega `ok` con su forma, o con un motivo GLOSADO (se dibuja
 * como «todavía no» con su porqué, jamás un panel de ceros); todo monto es entero o `null`.
 */
function erroresDeGasto(estado) {
  const e = [];
  const g = estado.gasto;
  if (!g || typeof g !== "object") return ["gasto:sin-modelo"];
  const glosado = (b, donde) => {
    if (!b || typeof b.ok !== "boolean") { e.push(`${donde}:sin-ok`); return false; }
    if (!b.ok && (typeof estado.glosas?.[b.motivo] !== "string" || estado.glosas[b.motivo].length < 8)) e.push(`${donde}:motivo-sin-glosa:${b.motivo}`);
    return b.ok;
  };
  const montos = (x, claves, donde) => { for (const k of claves) if (!esMonto(x?.[k] ?? null)) e.push(`${donde}:${k}`); };
  if (glosado(g.mes, "gasto.mes")) {
    if (!esMes(g.mes.comparado?.mes) || !Array.isArray(g.mes.ventana?.meses)) e.push("gasto.mes:sin-comparado");
    for (const [i, c] of [...(g.mes.cubetas ?? []), ...(g.mes.categorias ?? [])].entries()) {
      montos(c, ["mes_centavos", "promedio_centavos", "diferencia_centavos"], `gasto.mes#${i}`);
      if (!DIRECCIONES_DE_GASTO.includes(c.direccion)) e.push(`gasto.mes#${i}:direccion:${c.direccion}`);
      if ("semaforo" in c || "pastilla" in c) e.push(`gasto.mes#${i}:semaforo`);
    }
    if (!(g.mes.cubetas ?? []).every((c) => CUBETAS_DE_GASTO.includes(c.cubeta))) e.push("gasto.mes:cubeta-desconocida");
  }
  if (glosado(g.recortable, "gasto.recortable")) {
    g.recortable.filas.forEach((f, i) => {
      montos(f, ["libera_centavos", "interes_centavos"], `gasto.recortable#${i}`);
      if (f.meses_direccion != null && !DIRECCIONES_DE_MESES.includes(f.meses_direccion)) e.push(`gasto.recortable#${i}:meses:${f.meses_direccion}`);
      if (f.escenario != null && (typeof f.escenario !== "object" || Object.values(f.escenario).some((t) => typeof t !== "string"))) e.push(`gasto.recortable#${i}:escenario-sin-forma`);
    });
  }
  if (glosado(g.comercios, "gasto.comercios")) {
    g.comercios.categorias.forEach((c, i) => {
      if (!Array.isArray(c.comercios)) { e.push(`gasto.comercios#${i}:no-lista`); return; }
      c.comercios.forEach((m, j) => { if (typeof m.comercio !== "string" || !m.comercio || !Number.isInteger(m.total_centavos) || !Array.isArray(m.movimientos)) e.push(`gasto.comercios#${i}.${j}:forma`); });
    });
  }
  if (glosado(g.banco, "gasto.banco")) {
    g.banco.meses.forEach((m, i) => { if (!esMes(m.mes) || !Number.isInteger(m.estados)) e.push(`gasto.banco#${i}:forma`); montos(m, ["intereses_centavos", "iva_centavos", "comisiones_centavos", "total_centavos"], `gasto.banco#${i}`); });
  }
  if (glosado(g.fugas, "gasto.fugas")) {
    g.fugas.lista.forEach((f, i) => { if (!CLASES_DE_FUGA_APP.includes(f.clase)) e.push(`gasto.fugas#${i}:clase:${f.clase}`); });
  }
  if (!g.ciegos || !Array.isArray(g.ciegos.carpetas)) e.push("gasto.ciegos:sin-forma");
  if (glosado(g.ritmo, "gasto.ritmo")) {
    if (!["pago", "calendario"].includes(g.ritmo.base)) e.push(`gasto.ritmo:base:${g.ritmo.base}`);
    for (const k of ["quincena", "semana"]) if (!Array.isArray(g.ritmo[k]) || g.ritmo[k].some((x) => !Number.isInteger(x?.promedio_centavos))) e.push(`gasto.ritmo:${k}`);
  }
  // «Explorar» (D-GASTO): el periodo y sus gráficas. Todo monto entero o `null`; un hueco NUNCA es
  // un cero, y ninguna fila de categoría trae semáforo (D1 = a sigue igual, decisión 2026-11-11).
  if (glosado(g.explorar, "gasto.explorar")) {
    const x = g.explorar;
    if (!TIPOS_DE_PERIODO_APP.includes(x.periodo?.tipo)) e.push(`gasto.explorar:tipo:${x.periodo?.tipo}`);
    if (x.periodo?.tipo === "mes" && !esMes(x.periodo.mes)) e.push("gasto.explorar:mes-forma");
    if (x.periodo?.tipo === "semana" && x.periodo.semana !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(x.periodo.semana))) e.push("gasto.explorar:semana-forma");
    if (x.periodo?.tipo === "rango" && (!esMes(x.periodo.desde) || !esMes(x.periodo.hasta))) e.push("gasto.explorar:rango-forma");
    montos(x.resumen ?? {}, ["total_centavos", "promedio_centavos", "diferencia_centavos"], "gasto.explorar.resumen");
    // La proyección «a este ritmo»: entera con su base de días, o `null` (callada: mes pasado,
    // periodo que no es un mes, o muy pocos días — nunca una cifra sin su porqué).
    const proy = x.resumen?.proyeccion ?? null;
    if (proy !== null && (!Number.isInteger(proy.proyectado_centavos) || proy.proyectado_centavos < 1
      || !Number.isInteger(proy.transcurridos) || proy.transcurridos < 1 || proy.transcurridos > 31
      || !Number.isInteger(proy.dias_mes) || proy.dias_mes < 28 || proy.dias_mes > 31)) e.push("gasto.explorar.resumen:proyeccion");
    if (!Number.isInteger(x.resumen?.n) || !DIRECCIONES_DE_GASTO.includes(x.resumen?.direccion)) e.push("gasto.explorar:resumen-forma");
    if (typeof x.resumen?.parcial !== "boolean") e.push("gasto.explorar:parcial");
    if (!esMonto(x?.media_mensual_centavos ?? null)) e.push("gasto.explorar:media-mensual");
    // La división del periodo (vida vs servicio de deuda, 0348→v2) y las alertas de tendencia:
    // siempre presentes (un cero observado es un dato, no un hueco), montos enteros.
    const vd = x.vida_deuda;
    if (!vd || !Number.isInteger(vd.consumo_centavos) || !Number.isInteger(vd.deuda_centavos) || !Number.isInteger(vd.n_consumo) || !Number.isInteger(vd.n_deuda)) e.push("gasto.explorar:vida-deuda-sin-forma");
    if (!Array.isArray(x.alertas)) e.push("gasto.explorar:alertas-no-lista");
    else x.alertas.forEach((a, i) => {
      if (typeof a?.categoria !== "string" || !a.categoria || !Number.isInteger(a?.meses_alza) || a.meses_alza < 1 || !Number.isInteger(a?.desde_centavos) || !Number.isInteger(a?.ahora_centavos)) e.push(`gasto.explorar.alertas#${i}:forma`);
    });
    if (!Array.isArray(x.referencia?.meses) || x.referencia.meses.some(m => !esMes(m)) || !Array.isArray(x.referencia?.parciales)) e.push("gasto.explorar:referencia");
    (x.categorias ?? []).forEach((c, i) => {
      montos(c, ["total_centavos", "promedio_centavos", "diferencia_centavos"], `gasto.explorar.categorias#${i}`);
      if (!DIRECCIONES_DE_GASTO.includes(c.direccion)) e.push(`gasto.explorar.categorias#${i}:direccion`);
      if ("semaforo" in c || "pastilla" in c) e.push(`gasto.explorar.categorias#${i}:semaforo`);
    });
    const t = x.tendencia ?? {};
    if (!["mes", "semana"].includes(t.unidad) || !Array.isArray(t.puntos) || !Array.isArray(t.series)) e.push("gasto.explorar:tendencia-forma");
    else t.series.forEach((s, i) => {
      if (!Array.isArray(s.datos) || s.datos.length !== t.puntos.length || s.datos.some((d) => !esMonto(d))) e.push(`gasto.explorar.tendencia#${i}:datos`);
    });
    (x.bancos ?? []).forEach((b, i) => {
      montos(b, ["total_centavos"], `gasto.explorar.bancos#${i}`);
      if (!Array.isArray(b.cuentas) || b.cuentas.some(c => !Number.isInteger(c.total_centavos))) e.push(`gasto.explorar.bancos#${i}:cuentas`);
      (b.principales ?? []).forEach((p, j) => montos(p, ["total_centavos"], `gasto.explorar.bancos#${i}.${j}`));
    });
    const cal = x.calor ?? {};
    if (!["pago", "calendario"].includes(cal.base) || !Array.isArray(cal.celdas) || cal.celdas.length !== 7
      || cal.celdas.some((f) => !Array.isArray(f) || f.length !== 5 || f.some((v) => !esMonto(v)))) e.push("gasto.explorar:calor-forma");
    const estadosDeDia = ["observado", "parcial", "sin-observar", "futuro", "fuera-del-periodo"];
    if (!Array.isArray(cal.estados) || cal.estados.length !== 7 || cal.estados.some(f => !Array.isArray(f) || f.length !== 5 || f.some(v => !estadosDeDia.includes(v)))) e.push("gasto.explorar:observacion");
    for (const campo of ["dias_observados", "dias_periodo"]) {
      if (!Array.isArray(cal[campo]) || cal[campo].length !== 7 || cal[campo].some(f => !Array.isArray(f) || f.length !== 5 || f.some(v => !Number.isInteger(v) || v < 0))) e.push(`gasto.explorar:${campo}`);
    }
    (x.habitos ?? []).forEach((h, i) => {
      if (!CLASES_DE_HABITO_APP.includes(h.clase)) e.push(`gasto.explorar.habitos#${i}:clase:${h.clase}`);
      if (!GRAFICAS_DE_HABITO_APP.includes(h.grafica)) e.push(`gasto.explorar.habitos#${i}:grafica:${h.grafica}`);
      const prueba = h.evidencia;
      const porDia = h.clase === "dia-caro" || h.clase === "disparo-tras-pago";
      if (prueba?.periodo?.tipo !== "rango" || !esMes(prueba.periodo.desde) || !esMes(prueba.periodo.hasta) || !prueba.filtros || !Array.isArray(prueba.filas)
        || prueba.filas.some(f => !Number.isInteger(f.centavos) || f.centavos < 0)
        || (prueba.comparacion !== null && (!Array.isArray(prueba.comparacion) || prueba.comparacion.some(f => !Number.isInteger(f.centavos) || f.centavos < 0)))
        || (porDia && [...prueba.filas, ...(prueba.comparacion ?? [])].some(f => !Number.isInteger(f.dias) || f.dias < 1))) e.push(`gasto.explorar.habitos#${i}:evidencia`);

    });
    if (x.detalle != null) {
      montos(x.detalle, ["total_centavos"], "gasto.explorar.detalle");
      if (!Array.isArray(x.detalle.comercios) || !Array.isArray(x.detalle.movimientos)) e.push("gasto.explorar:detalle-forma");
    }
    const o = x.opciones ?? {};
    if (!Array.isArray(o.meses) || !Array.isArray(o.semanas) || !Array.isArray(o.instituciones) || !Array.isArray(o.categorias)) e.push("gasto.explorar:opciones-forma");
  }
  return e;
}

/**
 * «Suscripciones y comisiones» (`SPEC-app-local§suscripciones`, PR 6): los MISMOS catálogos de
 * `recurrentes-modelo.mjs` (`CONFIANZAS`, `CUMPLE`), `decisiones-recurrentes.mjs` (`DECISIONES`,
 * `ESTADOS_DE_DECISION`), `comisiones-modelo.mjs` (`CLASES_DE_COMISION`, `LUGARES_DE_LA_APP`) y del
 * acto (`TIPOS_DE_RECURRENTE`); un test los cruza: acá se repiten porque este módulo no importa nada.
 */
export const CONFIANZAS_APP = Object.freeze(["segura", "probable", "posible"]);
export const DECISIONES_APP = Object.freeze(["conservar", "cancelar", "revisar"]);
export const ESTADOS_DE_DECISION_APP = Object.freeze(["sin-decidir", "conservar", "conservar-subio", "cancelar-esperando", "cancelar-confirmada", "cancelar-sigue-cobrando", "revisar", "huerfana"]);
export const TIPOS_DE_RECURRENTE_APP = Object.freeze(["suscripcion", "comision"]);
export const CLASES_DE_COMISION_APP = Object.freeze(["anualidad", "pago-tardio", "manejo-de-cuenta", "cajero", "disposicion-de-efectivo", "sobregiro", "otra"]);
export const CUMPLE_APP = Object.freeze(["si", "no", "sin-observar"]);
export const LUGARES_DE_EVITAR_APP = Object.freeze(["plan", "semana"]);
export const VIDAS_APP = Object.freeze(["activa", "sin-confirmar", "ya-no-cobra"]);
/** Las secciones de la pantalla, en su orden (el del mock aprobado). */
export const SECCIONES_DE_SUSCRIPCIONES = Object.freeze(["atencion", "por-decidir", "comisiones", "decididas", "ya-no-cobran", "posibles"]);

/**
 * DÓNDE SE VE cada cargo: la columna «Dónde se ve» de la tabla de estados de la cláusula, más la
 * confianza (lo posible va plegado, D5) y la vida (lo que ya no cobra se lista aparte). Es FORMA, no
 * juicio: el estado y la confianza ya los decidieron el acto y el detector; esto sólo dice en qué
 * sección se dibujan. La vista la pide acá y el contrato la exige a cada cargo.
 */
export function seccionDeRecurrente(it) {
  if (it.estado === "cancelar-sigue-cobrando" || it.estado === "conservar-subio") return "atencion";
  if (["conservar", "cancelar-esperando", "cancelar-confirmada"].includes(it.estado)) return "decididas";
  if (it.vida === "ya-no-cobra") return "ya-no-cobran";
  if (it.confianza === "posible") return "posibles";
  return it.tipo === "comision" ? "comisiones" : "por-decidir";
}

const esDia = (x) => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);
const esAncla = (x) => typeof x === "string" && /^[0-9a-f]{16,}$/i.test(x);

/**
 * «Suscripciones y comisiones». FAIL-CLOSED y SIN SEMÁFORO: cada cargo llega con su tipo, su ancla,
 * su confianza y su estado de los catálogos cerrados, su costo en centavos enteros (o `null`, un
 * hueco), su evidencia criterio por criterio, y sin pastilla ni color propio; un motivo se dice con
 * su glosa; un formulario de guardar sin token no existe.
 */
function erroresDeRecurrentes(estado) {
  const e = [];
  const s = estado.suscripciones;
  if (!s || typeof s !== "object") return ["suscripciones:sin-modelo"];
  const glosado = (m, donde) => { if (m != null && (typeof estado.glosas?.[m] !== "string" || estado.glosas[m].length < 8)) e.push(`${donde}:motivo-sin-glosa:${m}`); };
  const entero = (x) => Number.isInteger(x) && x >= 0;
  if (!esDia(s.hoy)) e.push("suscripciones:hoy");
  const t = s.se_cobra;
  if (!t || !Number.isInteger(t.al_mes_centavos) || !Number.isInteger(t.al_anio_centavos) || !entero(t.suscripciones) || !entero(t.comisiones)
    || typeof t.aproximado !== "boolean" || !t.fuera || !["posibles", "ya_no_cobran", "confirmadas"].every((k) => entero(t.fuera[k]))) e.push("suscripciones:se-cobra-sin-forma");
  if (!Array.isArray(s.banda) || s.banda.some((b) => typeof b?.institucion !== "string" || !(b.hasta === null || esDia(b.hasta)) || !entero(b.esperados) || b.esperados < 1)) e.push("suscripciones:banda-sin-forma");
  if (!Array.isArray(s.carpetas) || s.carpetas.some((c) => typeof c?.institucion !== "string" || !(c.hasta === null || esDia(c.hasta)))) e.push("suscripciones:carpetas-sin-forma");
  if (!Array.isArray(s.etiquetadas) || s.etiquetadas.some((x) => !["padres", "hermano"].includes(x?.etiqueta) || !entero(x.n) || !Number.isInteger(x.al_mes_centavos))) e.push("suscripciones:etiquetadas-sin-forma");
  if (s.contexto != null && (!esMonto(s.contexto.intereses_centavos) || !esMonto(s.contexto.iva_centavos) || !entero(s.contexto.n_meses_medidos ?? 0))) e.push("suscripciones:contexto-sin-forma");
  if (!entero(s.debiles)) e.push("suscripciones:debiles");
  if (!Array.isArray(s.comisiones_posibles) || s.comisiones_posibles.some((p) => !esDia(p?.fecha) || !Number.isInteger(p.importe_centavos) || !CLASES_DE_COMISION_APP.includes(p.clase))) e.push("suscripciones:comisiones-posibles-sin-forma");
  if (!Array.isArray(s.huerfanas) || s.huerfanas.some((h) => !esAncla(h?.ancla) || !DECISIONES_APP.includes(h.decision) || !esDia(h.fecha))) e.push("suscripciones:huerfanas-sin-forma");
  if (!Array.isArray(s.items)) return [...e, "suscripciones:items-no-lista"];
  const anclas = new Set();
  s.items.forEach((it, i) => {
    const d = `suscripciones#${i}`;
    if (!it || typeof it !== "object") { e.push(`${d}:no-objeto`); return; }
    if ("semaforo" in it || "pastilla" in it || "color" in it) e.push(`${d}:semaforo`);
    if (!TIPOS_DE_RECURRENTE_APP.includes(it.tipo)) e.push(`${d}:tipo:${it.tipo}`);
    if (!esAncla(it.ancla) || anclas.has(it.ancla)) e.push(`${d}:ancla`);
    anclas.add(it.ancla);
    if (!CONFIANZAS_APP.includes(it.confianza)) e.push(`${d}:confianza:${it.confianza}`);
    if (!ESTADOS_DE_DECISION_APP.includes(it.estado) || it.estado === "huerfana") e.push(`${d}:estado:${it.estado}`);
    if (it.decision !== null && !DECISIONES_APP.includes(it.decision)) e.push(`${d}:decision:${it.decision}`);
    if ((it.decision === null) !== (it.estado === "sin-decidir")) e.push(`${d}:decision-sin-estado`);
    if (it.vida !== null && !VIDAS_APP.includes(it.vida)) e.push(`${d}:vida:${it.vida}`);
    if (it.tipo === "comision" && !CLASES_DE_COMISION_APP.includes(it.clase)) e.push(`${d}:clase:${it.clase}`);
    if (it.nombre !== null && (typeof it.nombre !== "string" || !it.nombre)) e.push(`${d}:nombre`);
    if (typeof it.institucion !== "string" && it.institucion !== null) e.push(`${d}:institucion`);
    if (typeof it.suma !== "boolean" || (it.suma && it.confianza === "posible")) e.push(`${d}:suma`);
    const c = it.costo;
    if (c !== null && (!c || !Number.isInteger(c.al_mes_centavos) || !Number.isInteger(c.al_anio_centavos) || typeof c.aproximado !== "boolean")) e.push(`${d}:costo`);
    if (it.suma && c === null) e.push(`${d}:suma-sin-costo`);
    if (!it.ultimo || !esDia(it.ultimo.fecha) || !Number.isInteger(it.ultimo.importe_centavos) || !entero(it.cobros_n) || !entero(it.cobros_despues)) e.push(`${d}:cobros`);
    if (!Array.isArray(it.evidencia) || !it.evidencia.length || it.evidencia.some((x) => typeof x?.criterio !== "string" || !CUMPLE_APP.includes(x.cumple) || typeof x.dicho !== "string" || !x.dicho)) e.push(`${d}:evidencia`);
    const a = it.avisos;
    if (!a || typeof a.nueva !== "boolean" || !Array.isArray(a.tambien_en)
      || (a.subio !== null && (!Number.isInteger(a.subio?.antes_centavos) || !Number.isInteger(a.subio?.ahora_centavos) || !esDia(a.subio?.desde)))) e.push(`${d}:avisos`);
    if (it.como_se_evita !== null && (typeof it.como_se_evita?.texto !== "string" || /:\/\//.test(it.como_se_evita.texto) || !Array.isArray(it.como_se_evita.lleva_a) || it.como_se_evita.lleva_a.some((l) => !LUGARES_DE_EVITAR_APP.includes(l)))) e.push(`${d}:como-se-evita`);
    const f = it.efecto;
    if (f != null) {
      if (!esMonto(f.deja_de_salir_centavos) || !esMonto(f.interes_centavos) || !esMes(f.libre_antes) || !esMes(f.libre_despues)) e.push(`${d}:efecto`);
      if (f.meses_direccion != null && !DIRECCIONES_DE_MESES.includes(f.meses_direccion)) e.push(`${d}:efecto-meses`);
      if (f.interes_direccion != null && !DIRECCIONES_DE_INTERES.includes(f.interes_direccion)) e.push(`${d}:efecto-interes`);
      glosado(f.motivo, `${d}.efecto`);
    }
    if (!SECCIONES_DE_SUSCRIPCIONES.includes(seccionDeRecurrente(it))) e.push(`${d}:sin-seccion`);
  });
  const sim = estado.simulacion;
  if (sim != null) {
    const x = errorDeToken(sim.token, "suscripciones.simulacion");
    if (x) e.push(x);
    if (!sim.conteos || ![...DECISIONES_APP, "quitar"].every((k) => entero(sim.conteos[k]))) e.push("suscripciones.simulacion:conteos");
    if (!Array.isArray(sim.deseadas) || !sim.deseadas.length || sim.deseadas.some((r) => !esAncla(r?.ancla) || !(r.decision === null || DECISIONES_APP.includes(r.decision)))) e.push("suscripciones.simulacion:deseadas");
    if (!entero(sim.invalidas)) e.push("suscripciones.simulacion:invalidas");
    const f = sim.efecto;
    if (!f || !esMonto(f.deja_de_salir_centavos) || !esMonto(f.abono_suma_centavos) || !esMonto(f.ya_lo_pedia_centavos ?? null) || !esMonto(f.interes_centavos) || !esMes(f.libre_antes) || !esMes(f.libre_despues) || !entero(f.fuera)) e.push("suscripciones.simulacion:efecto");
    else {
      if (f.meses_direccion != null && !DIRECCIONES_DE_MESES.includes(f.meses_direccion)) e.push("suscripciones.simulacion:efecto-meses");
      if (f.interes_direccion != null && !DIRECCIONES_DE_INTERES.includes(f.interes_direccion)) e.push("suscripciones.simulacion:efecto-interes");
      if (f.plan != null && (typeof f.plan !== "object" || Object.values(f.plan).some((v) => typeof v !== "string"))) e.push("suscripciones.simulacion:plan-sin-forma");
      glosado(f.motivo, "suscripciones.simulacion.efecto");
    }
  }
  return e;
}

/** Un monto del escenario: centavos enteros o `null` (un hueco), jamás un texto o un flotante. */
const esMonto = (x) => x === null || Number.isInteger(x);
const esMes = (x) => x === null || (typeof x === "string" && /^\d{4}-\d{2}$/.test(x));

/**
 * «Armar escenario». FAIL-CLOSED: un monto que no es entero (o `null`), un mes sin forma, un motivo
 * dicho sin su glosa, una variable movida que no se guarda sin su porqué, o un formulario de guardar
 * sin token, y la página no se dibuja. La vista dibuja lo que llega; acá se exige que llegue entero.
 */
function erroresDeEscenario(estado) {
  const e = [];
  const glosado = (m, donde) => { if (m != null && (typeof estado.glosas?.[m] !== "string" || estado.glosas[m].length < 8)) e.push(`${donde}:motivo-sin-glosa:${m}`); };
  const v = estado.vigente;
  if (!v || typeof v !== "object") return ["escenario:sin-vigente"];
  if (!esMes(v.libre_en) || !esMonto(v.interes_centavos) || !esMonto(v.tope_centavos) || !esMonto(v.a_deuda_centavos)) e.push("escenario.vigente:forma");
  if (!Array.isArray(v.calendario) || v.calendario.some((c) => !esMes(c?.mes) || !Number.isInteger(c?.saldo_centavos))) e.push("escenario.vigente:calendario");
  glosado(v.motivo, "escenario.vigente");
  const x = estado.variables;
  if (!x || !Number.isInteger(x.nivel) || !Number.isInteger(x.pct_mixto) || !Number.isInteger(x.pct_sincat) || !Number.isInteger(x.extra_centavos)) e.push("escenario:variables-sin-forma");
  else if (!ORDENES_DE_ESCENARIO_APP.includes(x.orden)) e.push(`escenario:orden-desconocido:${x.orden}`);
  if (!Array.isArray(estado.errores)) e.push("escenario:errores-no-lista");
  else estado.errores.forEach((r, i) => { if (typeof r?.campo !== "string" || typeof r?.glosa !== "string" || r.glosa.length < 8) e.push(`escenario:error#${i}:sin-glosa`); });
  if (!Array.isArray(estado.categorias) || !Array.isArray(estado.bajables) || !Array.isArray(estado.ordenables)) e.push("escenario:controles-sin-forma");
  if (typeof estado.identidad?.ok !== "boolean" || !Array.isArray(estado.identidad?.campos)) e.push("escenario:sin-identidad");
  glosado(estado.motivo, "escenario");
  const s = estado.escenario;
  if (s == null) { if (!estado.motivo) e.push("escenario:sin-escenario-ni-motivo"); }
  else {
    for (const k of ["libre_en"]) if (!esMes(s[k])) e.push(`escenario.escenario:${k}`);
    for (const k of ["interes_centavos", "tope_centavos", "a_deuda_centavos", "abono_centavos", "necesario_centavos", "gasto_libre_centavos"]) if (!esMonto(s[k] ?? null)) e.push(`escenario.escenario:${k}`);
    if (s.diario && (!Number.isInteger(s.diario.minimo) || !Number.isInteger(s.diario.maximo))) e.push("escenario.escenario:diario-sin-rango");
    if (!Array.isArray(s.calendario) || s.calendario.some((c) => !esMes(c?.mes) || !Number.isInteger(c?.saldo_centavos))) e.push("escenario.escenario:calendario");
    if (!Array.isArray(s.recortes)) e.push("escenario.escenario:recortes-no-lista");
    if (!Array.isArray(s.bajas) || s.bajas.some((b) => !Number.isInteger(b?.centavos) || !Number.isInteger(b?.menos_al_mes_centavos))) e.push("escenario.escenario:bajas-sin-forma");
    glosado(s.motivo, "escenario.escenario");
    glosado(s.extraordinarios?.motivo, "escenario.extraordinarios");
  }
  const d = estado.diferencia;
  if (d != null) {
    if (d.meses_direccion != null && !DIRECCIONES_DE_MESES.includes(d.meses_direccion)) e.push(`escenario.diferencia:meses:${d.meses_direccion}`);
    if (d.interes_direccion != null && !DIRECCIONES_DE_INTERES.includes(d.interes_direccion)) e.push(`escenario.diferencia:interes:${d.interes_direccion}`);
    if (!esMonto(d.interes_centavos) || (d.meses !== null && !Number.isInteger(d.meses))) e.push("escenario.diferencia:forma");
    glosado(d.motivo, "escenario.diferencia");
  }
  if (!Array.isArray(estado.movidas)) e.push("escenario:movidas-no-lista");
  else estado.movidas.forEach((m, i) => {
    if (!VARIABLES_DE_ESCENARIO.includes(m?.variable)) e.push(`escenario:movida#${i}:desconocida`);
    else if (!m.guardable && (typeof m.glosa !== "string" || m.glosa.length < 8)) e.push(`escenario:movida#${i}:sin-porque`);
  });
  if (estado.usar != null && (typeof estado.usar !== "object" || Object.values(estado.usar).some((t) => typeof t !== "string"))) e.push("escenario:usar-sin-forma");
  const sim = estado.simulacion;
  if (sim != null) {
    if (typeof sim.ok !== "boolean") e.push("escenario.simulacion:sin-ok");
    else if (sim.ok) {
      const t = errorDeToken(sim.token, "escenario.simulacion");
      if (t) e.push(t);
      if (!Array.isArray(sim.declaraciones) || !sim.declaraciones.length || sim.declaraciones.some((x) => typeof x?.clase !== "string" || !Number.isInteger(x?.pct))) e.push("escenario.simulacion:sin-declaraciones");
      for (const k of ["antes", "despues"]) if (!sim[k]?.nivel || !sim[k]?.a_deuda || !sim[k]?.libre_en) e.push(`escenario.simulacion.${k}:sin-forma`);
      if (!sim.usar || typeof sim.usar !== "object") e.push("escenario.simulacion:sin-variables");
    } else if (!Array.isArray(sim.errores) || !sim.errores.length) e.push("escenario.simulacion:rechazo-sin-errores");
    else sim.errores.forEach((g, i) => { if (typeof g !== "string" || g.length < 8) e.push(`escenario.simulacion:error#${i}:sin-glosa`); });
    if (sim.no_se_guarda != null && (!Array.isArray(sim.no_se_guarda) || sim.no_se_guarda.some((n) => typeof n?.glosa !== "string" || n.glosa.length < 8))) e.push("escenario.simulacion:no-se-guarda-sin-porque");
  }
  return e;
}

/** Lo pendiente de aplicar (D9): un estado del vocabulario y los archivos que cambiaron. */
function errorDeAplicado(a, donde) {
  if (!a || typeof a !== "object") return `${donde}:aplicado-sin-forma`;
  if (!ESTADOS_DE_APLICADO_APP.includes(a.estado)) return `${donde}:aplicado-estado-desconocido:${a.estado}`;
  if (!Array.isArray(a.cambiaron) || a.cambiaron.some((k) => !ARCHIVOS_APLICADOS_APP.includes(k))) return `${donde}:aplicado-cambiaron-sin-forma`;
  if (a.estado === "pendiente" && !a.cambiaron.length) return `${donde}:pendiente-sin-que-cambio`;
  return null;
}

/** Una simulación que no se hizo: sus huecos, con glosa. Una que sí: su token. */
function erroresDeSimulacion(s, donde) {
  if (s == null) return [];
  if (typeof s.ok !== "boolean") return [`${donde}:sin-ok`];
  if (!s.ok) {
    const e = erroresDeHuecos(s.huecos ?? [], donde);
    if (!(s.huecos ?? []).length) e.push(`${donde}:rechazo-sin-huecos`);
    return e;
  }
  const x = errorDeToken(s.token, donde);
  return x ? [x] : [];
}

const esConteo = (n) => Number.isInteger(n) && n >= 0;

/** Las carpetas que se ofrecen para una regla o la vivienda: su id y si es una cuenta de débito. */
function errorDeCarpetas(cs, donde) {
  if (!Array.isArray(cs) || cs.some((c) => typeof c?.institucion !== "string" || !c.institucion || typeof c.debito !== "boolean")) return `${donde}:carpetas-sin-forma`;
  return null;
}

/**
 * VIVIENDA, la regla del total mensual (PR 3). FAIL-CLOSED: la regla declarada (o `null`), las
 * carpetas que se ofrecen, la simulación de declararla (con su token, sus meses y su sensibilidad) y
 * la de quitarla.
 */
function erroresDeDeclararVivienda(estado) {
  const e = [];
  const r = estado.regla;
  if (r !== null && r !== undefined) {
    if (!Number.isInteger(r.total_centavos) || !Number.isInteger(r.tolerancia_centavos) || !Array.isArray(r.instituciones)) e.push("vivienda:regla-sin-forma");
  }
  const x = errorDeCarpetas(estado.carpetas, "vivienda");
  if (x) e.push(x);
  const s = estado.declarar;
  e.push(...erroresDeSimulacion(s, "vivienda.declarar"));
  if (s?.ok) {
    if (!s.entrada || typeof s.entrada !== "object") e.push("vivienda.declarar:sin-entrada");
    if (s.medida) {
      const m = s.medida;
      if (!Array.isArray(m.meses) || !Array.isArray(m.lineas) || !Array.isArray(m.sensibilidad) || !Array.isArray(m.cambios)) e.push("vivienda.declarar:medida-sin-forma");
      for (const k of ["resueltos", "ambiguos", "sinCombinacion", "aVivienda", "aEfectivo"]) if (!esConteo(m[k])) e.push(`vivienda.declarar:sin-${k}`);
    }
  }
  e.push(...erroresDeSimulacion(estado.quitar, "vivienda.quitar"));
  return e;
}

/**
 * P5 · LAS REGLAS LOCALES (PR 3). FAIL-CLOSED: cada regla con su número, su texto, su categoría, su
 * lado y lo que captura HOY (o `null`: sin ledger no se midió, jamás un cero); el menú de categorías y
 * las carpetas; y las simulaciones de crear y de quitar, cada una con su token.
 */
function erroresDeReglas(estado) {
  const e = [];
  if (!Array.isArray(estado.reglas)) return ["reglas:no-lista"];
  estado.reglas.forEach((r, i) => {
    if (r?.n !== i + 1) e.push(`reglas#${i}:numero`);
    if (typeof r?.texto !== "string" || typeof r?.categoria !== "string" || !LADOS_DE_REGLA.includes(r?.lado)) e.push(`reglas#${i}:forma`);
    if (!Array.isArray(r?.instituciones) || !esConteo(r?.importes)) e.push(`reglas#${i}:carpetas-o-importes`);
    if (r?.capturas !== null && !esConteo(r?.capturas)) e.push(`reglas#${i}:capturas`);
  });
  if (!Array.isArray(estado.categorias) || estado.categorias.some((c) => typeof c !== "string")) e.push("reglas:categorias-sin-forma");
  const x = errorDeCarpetas(estado.carpetas, "reglas");
  if (x) e.push(x);
  const s = estado.simulacion;
  e.push(...erroresDeSimulacion(s, "reglas.simulacion"));
  if (s?.ok) {
    if (!s.entrada || typeof s.entrada !== "object") e.push("reglas.simulacion:sin-entrada");
    if (!Number.isInteger(s.numero)) e.push("reglas.simulacion:sin-numero");
    const m = s.medida;
    if (m != null && (!esConteo(m.capturadas) || !Array.isArray(m.roba) || !Array.isArray(m.por_mes))) e.push("reglas.simulacion:medida-sin-forma");
  }
  const q = estado.quitar;
  e.push(...erroresDeSimulacion(q, "reglas.quitar"));
  if (q?.ok && !Number.isInteger(q.n)) e.push("reglas.quitar:sin-numero");
  return e;
}

/**
 * APLICAR AL LIBRO (PR 3). FAIL-CLOSED: lo pendiente (D9) y, si se probó, el acuse del hijo en su
 * forma (conteos y porcentajes, ni un monto) con el token de lo que se vio.
 */
function erroresDeAplicar(estado) {
  const e = [];
  const x = errorDeAplicado(estado.aplicado, "aplicar");
  if (x) e.push(x);
  const s = estado.simulacion;
  e.push(...erroresDeSimulacion(s, "aplicar.simulacion"));
  if (s?.ok) {
    const a = s.acuse;
    if (!a || !esConteo(a.total) || !esConteo(a.categorizadas) || !esConteo(a.sin_categoria) || !esConteo(a.pendientes) || !esConteo(a.por_declarar)) e.push("aplicar.simulacion:acuse-sin-forma");
  }
  return e;
}

const esEnteroNoNeg = (x) => Number.isSafeInteger(x) && x >= 0;

/**
 * I3: lo que la pantalla puede decir de una revisión en espera. Sólo identidad, estado y CONTEOS:
 * los valores tecleados contra el papel viven en `correcciones` (de una revisión vigente) y en
 * ningún otro lado del estado.
 */
function erroresDeEsperas(estado) {
  const e = [];
  const r = estado.revision;
  if (r != null) {
    if (!Number.isSafeInteger(r.rev) || r.rev < 1) e.push("corregir.revision:rev");
    if (!ESTADOS_DE_REVISION_APP.includes(r.estado)) e.push("corregir.revision:estado");
    if (!INTENTOS_DE_REVISION_APP.includes(r.intento)) e.push("corregir.revision:intento");
    if (typeof r.vigente !== "boolean" || typeof r.libro_cambio !== "boolean") e.push("corregir.revision:vigencia");
    if (!Array.isArray(r.cambios) || !r.cambios.every((c) => CAMBIOS_DE_LECTURA_APP.includes(c)) || (r.vigente === (r.cambios?.length > 0))) e.push("corregir.revision:cambios");
    if (!BASES_DE_LECTURA_APP.includes(r.base)) e.push("corregir.revision:base");
    if (!Array.isArray(r.causas) || !r.causas.every((c) => CAUSAS_DE_CORRECCION_APP.includes(c))) e.push("corregir.revision:causas");
    if (r.vigente === true && Array.isArray(estado.correcciones) && Array.isArray(r.causas) && r.causas.length !== estado.correcciones.length) e.push("corregir.revision:correcciones-de-otra-revision");
    if (r.vigente === false && Array.isArray(estado.correcciones) && estado.correcciones.length) e.push("corregir.revision:aplica-una-revision-caducada");
  }
  if (!Array.isArray(estado.otras ?? [])) e.push("corregir:otras-no-lista");
  else (estado.otras ?? []).forEach((o, i) => {
    if (!/^[0-9a-f]{64}$/.test(o?.sha ?? "") || !Number.isSafeInteger(o?.rev) || o.rev < 1 || !esEnteroNoNeg(o?.n_correcciones) || !BASES_DE_LECTURA_APP.includes(o?.base)) e.push(`corregir:otra#${i}:sin-forma`);
  });
  if (estado.esperas != null) {
    if (!Array.isArray(estado.esperas)) e.push("corregir:esperas-no-lista");
    else estado.esperas.forEach((x, i) => {
      if (!/^[0-9a-f]{64}$/.test(x?.sha ?? "") || typeof x?.institucion !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(x?.periodo ?? "")
        || typeof x?.carpeta !== "string" || !BASES_DE_LECTURA_APP.includes(x?.base)) e.push(`corregir:espera#${i}:sin-identidad`);
      if (!ESTADOS_DE_REVISION_APP.includes(x?.estado) || !INTENTOS_DE_REVISION_APP.includes(x?.intento)) e.push(`corregir:espera#${i}:estado`);
      if (!esEnteroNoNeg(x?.n_correcciones) || !Number.isSafeInteger(x?.rev) || x.rev < 1) e.push(`corregir:espera#${i}:conteos`);
      const extra = Object.keys(x ?? {}).filter((k) => !["sha", "institucion", "periodo", "carpeta", "base", "estado", "intento", "n_correcciones", "rev", "actualizada_en", "actualizada_por"].includes(k));
      if (extra.length) e.push(`corregir:espera#${i}:campos-de-mas`);
    });
  }
  return e;
}

/** P2 «Corregir un mes»: el detalle sensible ya viene juzgado por `ingesta-pdf --detalle-json`. */
function erroresDeCorregir(estado) {
  const e = [];
  if (!Array.isArray(estado.correcciones)) e.push("corregir:correcciones-no-lista");
  else estado.correcciones.forEach((c, i) => {
    if (!CAUSAS_DE_CORRECCION_APP.includes(c?.modo)) e.push(`corregir:correccion#${i}:causa-desconocida`);
  });
  if (!Array.isArray(estado.causas) || estado.causas.join("|") !== CAUSAS_DE_CORRECCION_APP.join("|")) e.push("corregir:causas-no-cerradas");
  if (!Array.isArray(estado.componentes) || estado.componentes.join("|") !== COMPONENTES_DE_ASERCION_APP.join("|")) e.push("corregir:componentes-no-cerrados");
  if (estado.ref != null && typeof estado.ref !== "string") e.push("corregir:ref-no-texto");
  if (estado.modo != null && !CAUSAS_DE_CORRECCION_APP.includes(estado.modo)) e.push("corregir:modo-desconocido");
  e.push(...erroresDeEsperas(estado));
  const d = estado.documento;
  if (d == null) {
    if (!estado.filtros || typeof estado.filtros !== "object") e.push("corregir:sin-filtros");
    if (estado.revision != null) e.push("corregir:revision-sin-documento");
    return e;
  }
  if (typeof d.lectura !== "string" || !/^[0-9a-f]{16}$/.test(d.lectura)) e.push("corregir:documento-sin-lectura");
  if (typeof d.institucion !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(d.periodo ?? "")) e.push("corregir:documento-sin-identidad");
  if (typeof d.carpeta !== "string" || typeof d.perfil !== "string" || typeof d.ocr !== "boolean") e.push("corregir:documento-sin-origen");
  if (typeof d.sha !== "string" || !/^[0-9a-f]{64}$/.test(d.sha)) e.push("corregir:documento-sin-sha");
  if (!BASES_DE_LECTURA_APP.includes(d.base)) e.push("corregir:base-desconocida");
  if (!Array.isArray(d.sin_paso) || !d.sin_paso.every((r) => typeof r === "string")) e.push("corregir:sin-paso-no-lista");
  const det = d.detalle;
  if (!det || typeof det !== "object") e.push("corregir:sin-detalle");
  else {
    for (const k of ["filas", "perdidas", "omitidas", "acusadas", "implicaciones"]) if (!Array.isArray(det[k])) e.push(`corregir:detalle-${k}-no-lista`);
    for (const [k, lista] of [["fila", det.filas], ["perdida", det.perdidas]]) if (Array.isArray(lista)) lista.forEach((f, i) => {
      if (typeof f?.ref !== "string" || !Number.isInteger(f?.pagina) || !Number.isFinite(f?.y0)) e.push(`corregir:${k}#${i}:sin-geometria`);
      if (f?.fecha !== null && typeof f?.fecha !== "string") e.push(`corregir:${k}#${i}:fecha-invalida`);
      if (typeof f?.descripcion !== "string") e.push(`corregir:${k}#${i}:descripcion-invalida`);
      if (f?.monto_centavos !== null && !Number.isInteger(f?.monto_centavos)) e.push(`corregir:${k}#${i}:monto-invalido`);
    });
  }
  const refs = new Set([...(det?.filas ?? []), ...(det?.perdidas ?? [])].map((f) => f.ref));
  if (estado.ref != null && !refs.has(estado.ref)) e.push("corregir:ref-fuera-del-detalle");
  for (const [nombre, s] of [["simulacion", estado.simulacion], ["auto", estado.auto]]) {
    if (s == null) continue;
    if (typeof s.ok !== "boolean") { e.push(`corregir:${nombre}-sin-ok`); continue; }
    if (s.ok) {
      const x = errorDeToken(s.token, `corregir.${nombre}`); if (x) e.push(x);
      if (nombre === "simulacion" && (!s.acuse || typeof s.acuse.asercion_posible !== "boolean" || typeof s.acuse.cuadre_exacto !== "boolean" || typeof s.acuse.composicion_cierra !== "boolean")) e.push("corregir:simulacion-sin-acuse");
    } else {
      e.push(...erroresDeHuecos(s.huecos ?? [], `corregir.${nombre}`));
      const g = s.diagnostico;
      if (g != null && (typeof g.asercion_posible !== "boolean" || typeof g.cuadre_exacto !== "boolean" || typeof g.composicion_cierra !== "boolean")) e.push(`corregir:${nombre}-diagnostico-invalido`);
    }
  }
  return e;
}

const RE_KEBAB = /^[a-z0-9][a-z0-9-]*$/;
const RE_MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const esTexto = (x) => typeof x === "string" && x.length > 0;

/** Un documento del plan de carga, como lo muestra la pantalla (sin su ruta). */
function errorDeDocumento(d, donde, via = null) {
  if (!d || typeof d !== "object") return `${donde}:no-objeto`;
  for (const k of ["alias", "institucion", "perfil", "archivo"]) if (!esTexto(d[k])) return `${donde}:sin-${k}`;
  if (!RE_MES.test(d.periodo ?? "")) return `${donde}:sin-periodo`;
  if (!VIAS_DE_CARGA_APP.includes(d.via) || (via && d.via !== via)) return `${donde}:via-${d.via}`;
  return null;
}

/**
 * I4 «Tus estados de cuenta»: los MISMOS vocabularios de `recepcion-pdf.mjs` (`MOTIVOS_DE_RECEPCION`,
 * `ESTADOS_DE_LOTE`; un test los cruza: acá se repiten porque este módulo no importa nada) y los
 * resultados de `acciones/estados.mjs`.
 */
export const MOTIVOS_DE_RECEPCION_APP = Object.freeze([
  "demasiados-archivos", "archivo-vacio", "archivo-muy-grande", "no-es-pdf",
  "repetido-en-el-lote", "ya-en-la-bandeja", "ya-en-tu-archivo", "sin-espacio", "espacio-sin-medir", "no-se-copio",
]);
export const ESTADOS_DE_LOTE_APP = Object.freeze(["se-intentara", "requiere-ocr", "mes-ocupado", "mes-repetido", "sin-mes", "otra-cuenta", "sin-cuenta", "en-su-carpeta", "ya-no-esta"]);
export const RESULTADOS_DE_ESTADOS = Object.freeze(["entro", "no-entro", "requiere-ocr", "detenido"]);
const RE_LOTE = /^[0-9a-f]{64}(,[0-9a-f]{64})*$/;

/** 0421: el primer estado a traer es un mes, la fecha de su corte (o de su cota), si es exacta y el siguiente; nada más. */
const esPrimerEstado = (p) => p != null && RE_MES.test(p.periodo ?? "") && RE_MES.test(p.siguiente ?? "")
  && /^\d{4}-\d{2}-\d{2}$/.test(p.corte ?? "") && typeof p.exacto === "boolean";

function erroresDeEstados(estado) {
  const e = [];
  if (estado.cuenta != null) {
    const c = estado.cuenta;
    if (!/^[0-9a-f]{64}$/.test(c.clave ?? "") || !esTexto(c.etiqueta) || !esTexto(c.de)
      || !Array.isArray(c.meses) || c.meses.some((m) => !RE_MES.test(m.periodo ?? "") || !esTexto(m.nombre) || (m.en_disco != null && typeof m.en_disco !== "boolean"))
      || typeof c.sin_mes !== "boolean") e.push("estados:cuenta-invalida");
    else if (c.primero != null && (!c.sin_mes || !esPrimerEstado(c.primero))) e.push("estados:primero-invalido");
    // P4 (recibo 0425): los datos del corte que el lector no leyó, sólo sin meses pendientes; el último mes cargado o nada.
    else if (c.corte_sin_leer != null && (!Array.isArray(c.corte_sin_leer) || c.corte_sin_leer.some((x) => !["saldo", "pago_minimo"].includes(x))
      || (c.corte_sin_leer.length && (c.meses.length || c.sin_mes)) || (c.ultimo != null && !RE_MES.test(c.ultimo)))) e.push("estados:corte-sin-leer-invalido");
  }
  if (estado.remoto != null && typeof estado.remoto !== "boolean") e.push("estados:remoto-invalido");
  if (!["mac", "capitan", "pareja"].includes(estado.puerta)) e.push("estados:puerta-invalida"); // quién mira decide los bloques (FIC-99)
  if (estado.bandeja != null) e.push(...erroresDeBandeja(estado.bandeja), ...erroresDeHuecos(estado.bandeja.huecos ?? [], "bandeja"));
  const l = estado.limites;
  if (!l || !esConteo(l.archivos) || !esConteo(l.mb_por_archivo) || !esConteo(l.mb_lote)) e.push("estados:sin-limites");
  if (estado.en_bandeja_otros != null && !esConteo(estado.en_bandeja_otros)) e.push("estados:otros");
  const r = estado.recepcion;
  if (r != null) {
    if (!Array.isArray(r)) e.push("estados.recepcion:no-lista");
    else r.forEach((x, i) => {
      if (!esTexto(x?.nombre) || typeof x.ok !== "boolean") e.push(`estados.recepcion#${i}:forma`);
      else if (x.ok && !esTexto(x.guardado_como)) e.push(`estados.recepcion#${i}:sin-nombre`);
      else if (!x.ok && (!MOTIVOS_DE_RECEPCION_APP.includes(x.motivo) || typeof x.glosa !== "string" || x.glosa.length < 8)) e.push(`estados.recepcion#${i}:motivo`);
    });
  }
  const lt = estado.lote;
  if (lt != null) {
    if (!RE_LOTE.test(lt.lote ?? "")) e.push("estados.lote:sin-lote");
    if (lt.token != null) { const x = errorDeToken(lt.token, "estados.lote"); if (x) e.push(x); }
    if (!Array.isArray(lt.docs) || !lt.docs.length) e.push("estados.lote:sin-docs");
    else lt.docs.forEach((d, i) => {
      if (!ESTADOS_DE_LOTE_APP.includes(d?.estado)) e.push(`estados.lote.doc#${i}:estado`);
      else if (d.periodo != null && !RE_MES.test(d.periodo)) e.push(`estados.lote.doc#${i}:periodo`);
      else if (["se-intentara", "requiere-ocr", "mes-ocupado", "mes-repetido"].includes(d.estado) && (!esTexto(d.destino) || !esTexto(d.nombre))) e.push(`estados.lote.doc#${i}:sin-destino`);
    });
  }
  const rs = estado.resultados;
  if (rs != null) {
    if (!Array.isArray(rs)) e.push("estados.resultados:no-lista");
    else rs.forEach((x, i) => {
      if (!RESULTADOS_DE_ESTADOS.includes(x?.estado) || !esTexto(x.archivo)) e.push(`estados.resultado#${i}:forma`);
      else if (x.estado === "entro" && ((x.filas_nuevas != null && !esConteo(x.filas_nuevas)) || (x.verificacion != null && !VERIFICACIONES_APP.includes(x.verificacion)))) e.push(`estados.resultado#${i}:resultado`);
      else if (["no-entro", "detenido"].includes(x.estado) && !RE_KEBAB.test(x.motivo ?? "")) e.push(`estados.resultado#${i}:sin-motivo`);
      else if (["entro", "no-entro", "requiere-ocr"].includes(x.estado) && (!esTexto(x.alias) || !RE_MES.test(x.periodo ?? ""))) e.push(`estados.resultado#${i}:sin-alias`);
    });
  }
  e.push(...erroresDeSimulacion(estado.ocr, "estados.ocr"));
  if (estado.ocr?.ok && (!esTexto(estado.ocr.alias) || !RE_MES.test(estado.ocr.periodo ?? ""))) e.push("estados.ocr:sin-documento");
  return e;
}

/** P4 «Bandeja y carga» (lista de `estados`, recibo 0429), FAIL-CLOSED: qué haría el viaje, un renglón por estado, «cargar todo» con token, progreso y las dos simulaciones. */
function erroresDeFila(f, donde) {
  if (!f || typeof f !== "object") return [`${donde}:no-objeto`];
  const e = [];
  if (!ESTADOS_DE_FILA_APP.includes(f.estado)) return [`${donde}:estado`];
  if (!esTexto(f.clave) || !esTexto(f.cuenta)) e.push(`${donde}:sin-cuenta`);
  if (f.periodo != null && !RE_MES.test(f.periodo)) e.push(`${donde}:periodo`);
  if (!Array.isArray(f.archivos) || !f.archivos.every(esTexto)) e.push(`${donde}:archivos`);
  if (f.via != null && !VIAS_DE_CARGA_APP.includes(f.via)) e.push(`${donde}:via`);
  // Lo que se puede volver a pedir lleva su identidad del plan: alias, mes y vía.
  const pedible = f.estado === "listo" || f.estado === "cargando" || (f.estado === "no-se-pudo" && f.origen === "carga");
  if (pedible && (!esTexto(f.alias) || !RE_MES.test(f.periodo ?? "") || !VIAS_DE_CARGA_APP.includes(f.via))) e.push(`${donde}:sin-pedido`);
  if (f.estado === "cargando" && (!f.turno || !esConteo(f.turno.n) || !esConteo(f.turno.de) || f.turno.n < 1 || f.turno.n > f.turno.de || typeof f.turno.ahora !== "boolean")) e.push(`${donde}:turno`);
  if (f.estado === "no-se-pudo" && (!ORIGENES_DE_NO_SE_PUDO_APP.includes(f.origen) || !RE_KEBAB.test(f.motivo ?? ""))) e.push(`${donde}:sin-motivo`);
  if (f.estado === "cargado" && f.resultado != null) {
    const r = f.resultado;
    if ((r.filas_nuevas != null && !esConteo(r.filas_nuevas)) || (r.verificacion != null && !VERIFICACIONES_APP.includes(r.verificacion))) e.push(`${donde}:resultado`);
  }
  if (typeof f.otro_cargado !== "boolean") e.push(`${donde}:otro-cargado`);
  return e;
}

function erroresDeBandeja(estado) {
  const e = [];
  const o = estado.ordenar;
  if (o != null) {
    if (!Array.isArray(o.clasificados) || !Array.isArray(o.pendientes)) e.push("bandeja.ordenar:sin-listas");
    else {
      o.clasificados.forEach((c, i) => {
        if (!["archivo", "destino", "nombre", "perfil", "via"].every((k) => esTexto(c?.[k])) || (c.periodo != null && !RE_MES.test(c.periodo))) e.push(`bandeja.ordenar.clasificado#${i}:forma`);
      });
      o.pendientes.forEach((p, i) => {
        if (!esTexto(p?.archivo) || !RE_KEBAB.test(p?.motivo ?? "") || typeof p?.glosa !== "string" || p.glosa.length < 8) e.push(`bandeja.ordenar.pendiente#${i}:forma`);
      });
    }
    if (o.pdftotext != null && typeof o.pdftotext !== "boolean") e.push("bandeja.ordenar:pdftotext");
  }
  if (estado.filas != null) {
    if (!Array.isArray(estado.filas)) e.push("bandeja.filas:no-lista");
    else {
      estado.filas.forEach((f, i) => e.push(...erroresDeFila(f, `bandeja.fila#${i}`)));
      const claves = estado.filas.map((f) => f?.clave);
      if (new Set(claves).size !== claves.length) e.push("bandeja.filas:clave-repetida");
    }
  }
  const t = estado.todo;
  if (t != null) {
    const x = errorDeToken(t.token, "bandeja.todo");
    if (x) e.push(x);
    if (!Array.isArray(t.items) || !t.items.length) e.push("bandeja.todo:sin-items");
    else t.items.forEach((d, i) => { const y = errorDeDocumento(d, `bandeja.todo.item#${i}`); if (y) e.push(y); });
    if (estado.progreso?.estado === "en-curso") e.push("bandeja.todo:con-carga-en-curso");
  }
  const pr = estado.progreso;
  if (pr != null && (!["en-curso", "terminada"].includes(pr.estado) || !esConteo(pr.hechos) || !esConteo(pr.de) || pr.de < 1 || pr.hechos > pr.de
    || !esConteo(pr.entraron) || !esConteo(pr.no_entraron) || pr.entraron + pr.no_entraron !== pr.hechos)) e.push("bandeja.progreso:forma");
  e.push(...erroresDeSimulacion(estado.mover, "bandeja.mover"));
  if (estado.mover?.ok && (!Array.isArray(estado.mover.clasificados) || !estado.mover.clasificados.length)) e.push("bandeja.mover:sin-clasificados");
  e.push(...erroresDeSimulacion(estado.carga, "bandeja.carga"));
  if (estado.carga?.ok) {
    const c = estado.carga;
    if (!c.pedido || typeof c.pedido !== "object") e.push("bandeja.carga:sin-pedido");
    if (!Array.isArray(c.items) || !c.items.length) e.push("bandeja.carga:sin-items");
    else c.items.forEach((d, i) => { const x = errorDeDocumento(d, `bandeja.carga.item#${i}`); if (x) e.push(x); });
  }
  return e;
}

/**
 * «Tu presupuesto». FAIL-CLOSED: el nivel con su fuente, el tope con su monto o su motivo glosado, la
 * capacidad por nivel (el tope SIEMPRE entero; el abono entero o `null` con su motivo), lo gastado
 * contra su referencia por categoría (dirección cerrada), la cobertura declarada y los apartados
 * (entero o `null`: sin medir, jamás un cero inventado). Todo monto entero o `null`.
 */
function erroresDePresupuesto(estado) {
  const e = [];
  const g = estado.presupuesto;
  if (!g || typeof g !== "object") return ["presupuesto:sin-modelo"];
  const glosa = (m, donde) => { if (typeof estado.glosas?.[m] !== "string" || estado.glosas[m].length < 8) e.push(`${donde}:motivo-sin-glosa:${m}`); };
  const monto = (x, k, donde) => { if (!esMonto(x?.[k] ?? null)) e.push(`${donde}:${k}`); };
  if (!g.nivel || typeof g.nivel.nombre !== "string" || (g.nivel.pct !== null && !Number.isInteger(g.nivel.pct)) || typeof g.nivel.fuente !== "string") e.push("presupuesto:nivel-sin-forma");
  for (const b of ["tope", "a_deuda"]) {
    if (!g[b] || typeof g[b].ok !== "boolean") { e.push(`presupuesto.${b}:sin-ok`); continue; }
    if (!g[b].ok) glosa(g[b].motivo, `presupuesto.${b}`);
    monto(g[b], "centavos", `presupuesto.${b}`);
  }
  if (g.a_deuda?.libre_en !== null && !esMes(g.a_deuda?.libre_en)) e.push("presupuesto.a_deuda:libre-en");
  if (!g.diario || !esMonto(g.diario.minimo) || !esMonto(g.diario.maximo) || !esMonto(g.diario.tope_quincena)) e.push("presupuesto:diario-sin-forma");
  if (!g.capacidad || typeof g.capacidad.ok !== "boolean") e.push("presupuesto.capacidad:sin-ok");
  else if (!g.capacidad.ok) glosa(g.capacidad.motivo, "presupuesto.capacidad");
  else {
    if (!Array.isArray(g.capacidad.niveles) || !g.capacidad.niveles.length) e.push("presupuesto.capacidad:sin-niveles");
    else g.capacidad.niveles.forEach((n, i) => {
      if (typeof n?.nombre !== "string" || !Number.isInteger(n?.nivel) || !Number.isInteger(n?.tope_centavos)) e.push(`presupuesto.capacidad#${i}:forma`);
      monto(n, "abono_centavos", `presupuesto.capacidad#${i}`);
      if (n?.abono_centavos === null && n?.motivo == null) e.push(`presupuesto.capacidad#${i}:abono-sin-motivo`);
      if (n?.motivo != null) glosa(n.motivo, `presupuesto.capacidad#${i}`);
    });
  }
  const filaCat = (f, donde) => {
    if (typeof f?.categoria !== "string" || !f.categoria) e.push(`${donde}:sin-categoria`);
    monto(f, "gastado_centavos", donde);
    monto(f, "referencia_centavos", donde);
    if (f?.direccion !== "encima" && f?.direccion !== "dentro") e.push(`${donde}:direccion:${f?.direccion}`);
  };
  if (!g.por_categoria || typeof g.por_categoria.ok !== "boolean") e.push("presupuesto.por-categoria:sin-ok");
  else if (!g.por_categoria.ok) glosa(g.por_categoria.motivo, "presupuesto.por-categoria");
  else {
    const c = g.por_categoria.comparado;
    if (!c || !esMes(c?.mes) || !["en-curso", "ultimo-cerrado"].includes(c?.tipo) || !Number.isInteger(c?.n_filas) || typeof c?.provisional !== "boolean" || typeof c?.a_medio_ingerir !== "boolean") e.push("presupuesto.por-categoria:comparado-sin-forma");
    for (const [lista, nombre] of [["libres", "libres"], ["no_recorta", "no-recorta"]]) {
      if (!Array.isArray(g.por_categoria[lista])) { e.push(`presupuesto.por-categoria:${nombre}-no-lista`); continue; }
      g.por_categoria[lista].forEach((f, i) => filaCat(f, `presupuesto.por-categoria.${nombre}#${i}`));
    }
    const s = g.por_categoria.sin_categoria;
    if (!s) e.push("presupuesto.por-categoria:sin-sin-categoria");
    else {
      filaCat(s, "presupuesto.por-categoria.sin-categoria");
      const pr = s.proporcion;
      if (!pr || (pr.mes !== null && typeof pr.mes !== "number") || (pr.ventana !== null && typeof pr.ventana !== "number") || typeof pr.difieren !== "boolean") e.push("presupuesto.por-categoria:proporcion-sin-forma");
    }
  }
  if (!g.cobertura || (g.cobertura.pct !== null && typeof g.cobertura.pct !== "number") || (g.cobertura.hasta !== null && !esMes(g.cobertura.hasta))) e.push("presupuesto:cobertura-sin-forma");
  else if (g.cobertura.pct === null) glosa(g.cobertura.motivo ?? "sin-raiz", "presupuesto.cobertura");
  monto(g, "apartados_centavos", "presupuesto");
  // «Llevas gastado» + la proyección «a este ritmo»: el mes con su base de días, montos enteros o
  // `null` (callada: día 1–2, sin gasto, o el comparado no es el mes en curso).
  const py = g.proyeccion ?? null;
  if (py !== null && (!esMes(py.mes) || !Number.isInteger(py.gastado_centavos) || py.gastado_centavos < 0
    || !esMonto(py.proyectado_centavos) || (py.pct_tope !== null && (typeof py.pct_tope !== "number" || py.pct_tope < 0 || py.pct_tope > 1000))
    || (py.transcurridos !== null && (!Number.isInteger(py.transcurridos) || py.transcurridos < 1 || py.transcurridos > 31))
    || (py.dias_mes !== null && (!Number.isInteger(py.dias_mes) || py.dias_mes < 28 || py.dias_mes > 31)))) e.push("presupuesto:proyeccion-sin-forma");
  return e;
}

/**
 * EL VALIDADOR, fail-closed. Devuelve la lista de errores (vacía = válido). No arregla nada.
 * @returns {string[]}
 */
/** «Novedades» (P3): versiones con texto ya leído; la instalada se DICE con su estado, jamás se supone. */
function erroresDeNovedades(n) {
  if (!n || typeof n !== "object" || !Array.isArray(n.versiones) || !esConteo(n.ilegibles)) return ["novedades:sin-forma"];
  const e = [];
  const version = (v) => /^v\d+\.\d+(?:\.\d+)?$/.test(v ?? "");
  const textos = (xs) => Array.isArray(xs) && xs.every((x) => typeof x === "string" && x.length > 0);
  if (!["instalada", "adelantada", "sin-comparar", "a-medias", "sin-registro", "ilegible"].includes(n.instalada?.estado)
    || (n.instalada.version !== null && !version(n.instalada.version))) e.push("novedades:instalada-sin-forma");
  n.versiones.forEach((v, i) => {
    if (!version(v?.version) || !/^\d{4}-\d{2}-\d{2}$/.test(v.fecha ?? "") || !textos(v.nuevos) || !textos(v.arreglos) || !esConteo(v.por_dentro)) e.push(`novedades:version#${i}:sin-forma`);
  });
  // La oferta de versión (FIC-38) sólo existe en la app de la Mac y sólo la deja la ventana.
  const o = n.oferta;
  if (o !== undefined && o !== null) {
    const lista = o.estado === "lista";
    if (!["lista", "al-dia", "fuente-no-local", "sin-fuente", "no-leida", "sin-registro", "a-medias", "sin-consultar"].includes(o.estado) || typeof o.puede_volver !== "boolean"
      || !Array.isArray(o.omitidas) || o.omitidas.some((x) => !version(x?.version) || typeof x.motivo !== "string")
      || (lista && (!version(o.version) || o.notas?.version !== o.version || !textos(o.notas.nuevos) || !textos(o.notas.arreglos) || !esConteo(o.notas.por_dentro)))) e.push("novedades:oferta-sin-forma");
  }
  return e;
}

/** El modelo de los bloques que fueron «Salud de tus datos»: cada destino trae sólo los que dibuja (FIC-101). */
export function erroresDeSalud(s) {
  if (!s || typeof s !== "object") return ["salud:sin-modelo"];
  const e = [];
  const texto = (x) => typeof x === "string" && x.length > 0;
  const cuenta = (x) => texto(x) && /^Cuenta \d+(?: · [^\d]+)?$/.test(x);
  const fecha = (x) => /^\d{4}-\d{2}-\d{2}$/.test(x ?? "");
  const instante = (x) => typeof x === "string" && Number.isFinite(Date.parse(x));
  const porcentaje = (x) => typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 100;
  const lista = (x, nombre, pred) => {
    if (!Array.isArray(x) || !x.every(pred)) e.push(`salud:${nombre}-sin-forma`);
  };
  const opcional = (x, nombre, pred) => { if (x !== null) lista(x, nombre, pred); };
  const trae = (k) => s[k] !== undefined;
  if (trae("ledger_leido") && typeof s.ledger_leido !== "boolean") e.push("salud:sin-lectura-del-libro");
  if (trae("cobertura")) {
    const c = s.cobertura;
    if (!c || typeof c.conocida !== "boolean" || !["ciego", "vacia", "parcial", "completa"].includes(c.nivel)
      || !texto(c.frase) || (c.pct !== null && !porcentaje(c.pct))) e.push("salud:cobertura-sin-forma");
    else lista(c.cuentas, "cuentas", (f) => cuenta(f?.cuenta) && Array.isArray(f.filas)
      && f.filas.every((m) => esMes(m?.periodo) && ["cargado", "en-disco", "falta"].includes(m.estado)));
    if (c?.conocida && (!["enDisco", "faltan", "exigibles", "sinPeriodo", "huerfanos"].every((k) => esConteo(c[k]))
      || (s.ledger_leido ? !esConteo(c.cargados) : c.cargados !== null || c.pct !== null))) e.push("salud:cobertura-sin-conteos");
  }
  if (trae("descargas") && s.descargas !== null) {
    const d = s.descargas;
    if (!d || !fecha(d.hoy) || !esConteo(d.graciaDias) || !d.total
      || !["nCuentas", "nFaltan", "nVencidos", "nCuentasVencidas", "nCuentasSinCorte"].every((k) => esConteo(d.total[k]))) e.push("salud:descargas-sin-forma");
    else lista(d.filas, "descargas", (f) => cuenta(f?.cuenta) && esConteo(f.nFaltan) && esConteo(f.nVencidos)
      && (f.proximo === null || fecha(f.proximo)) && (f.diasAProximo === null || esConteo(f.diasAProximo))
      && Array.isArray(f.faltan) && f.faltan.every(esMes) && Array.isArray(f.vencidos)
      && f.vencidos.every((v) => esMes(v?.periodo) && fecha(v.corte) && esConteo(v.diasDesdeCorte))
      && f.nFaltan === f.faltan.length && f.nVencidos === f.vencidos.length
      && (f.siguiente === null || (esMes(f.siguiente?.periodo) && fecha(f.siguiente.desde))));
  }
  if (trae("en_bandeja") && s.en_bandeja !== null && !esConteo(s.en_bandeja)) e.push("salud:sin-bandeja");
  if (trae("estados")) opcional(s.estados, "estados", (f) => cuenta(f?.cuenta) && esMes(f.mes)
    && [f.E1, f.E2, f.E3].every((v) => ["cuadra", "rota", "tipificado", "no-evaluable"].includes(v)));
  if (trae("campos")) {
    if (s.campos !== null && (!s.campos || !esConteo(s.campos.total) || !esConteo(s.campos.verificados)
      || s.campos.verificados > s.campos.total || !s.campos.por_motivo
      || !Object.entries(s.campos.por_motivo).every(([k, v]) => ESTADOS_DE_ORIGEN.includes(k) && esConteo(v)))) e.push("salud:campos-sin-forma");
    if (s.campos?.por_motivo && Object.values(s.campos.por_motivo).reduce((a, b) => a + b, s.campos.verificados) !== s.campos.total) e.push("salud:campos-sin-denominador");
  }
  if (trae("categorias")) opcional(s.categorias, "categorias", (m) => esMes(m?.mes) && esConteo(m.movimientos) && m.movimientos > 0
    && esConteo(m.sin_categoria) && m.sin_categoria <= m.movimientos && porcentaje(m.pct));
  if (trae("actividad")) opcional(s.actividad, "actividad", (a) => cuenta(a?.cuenta) && esConteo(a.movimientos) && fecha(a.hasta) && instante(a.cargada_en));
  if (trae("version") && s.version !== null && (!/^[a-f0-9]{7,40}$/.test(s.version?.revision ?? "")
    || (s.version.etiqueta !== null && !/^v\d+\.\d+(?:\.\d+)?$/.test(s.version.etiqueta)))) e.push("salud:version-sin-forma");
  if (trae("canary") && s.canary !== null && (!instante(s.canary?.fecha) || !["ok", "alarma"].includes(s.canary?.estado))) e.push("salud:canary-sin-forma");
  if (trae("respaldo") && s.respaldo !== null) e.push("salud:respaldo-sin-registro-local");
  // Ni un importe o detalle accidental viaja a esta superficie, tampoco oculto en el estado.
  const recorrer = (o) => {
    if (!o || typeof o !== "object") return;
    for (const [k, v] of Object.entries(o)) {
      if (/centavos|monto|descripcion|terminacion|clabe|rfc|archivo|sha256/i.test(k)) e.push(`salud:detalle-prohibido:${k}`);
      recorrer(v);
    }
  };
  recorrer(s);
  return e;
}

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
        || Object.entries(CAMPOS_DE_HISTORIAL).some(([k, valores]) => !valores.includes(r[k]))) e.push("historial:registro-invalido");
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
  e.push(...erroresDeLimites(estado), ...erroresDeAparatos(estado), ...erroresDeAgentes(estado), ...erroresDeLinea(estado), ...erroresDeContador(estado));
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
