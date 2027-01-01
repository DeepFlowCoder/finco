// @ts-check
// P1 · SPEC-app-local§hogar H6/H8. Catálogo PURO y CERRADO por método + ruta.
// Sin inferir por sufijo, por GET/POST ni por la clase de una ruta parecida.
import { RUTAS } from "./app-local/contrato.mjs";
import { CLASES_DE_LINEA } from "./app-local/contrato-linea.mjs";

export const CLASES_POR_RUTA = Object.freeze({
  [`GET ${RUTAS.portada}`]: "lectura",
  [`GET ${RUTAS.historial}`]: "lectura",
  [`GET ${RUTAS.entrar}`]: "lectura",
  [`POST ${RUTAS.entrar}`]: "lectura", // código por cuerpo, jamás por URL
  ["GET /favicon.ico"]: "lectura",
  ["POST /salir"]: "lectura",
  ["GET /graficas"]: "lectura", // retirada: sólo redirige al tablero
  [`GET ${RUTAS.grupos}`]: "lectura",
  [`POST ${RUTAS.gruposSimular}`]: "cotidiana",
  [`POST ${RUTAS.gruposGuardar}`]: "cotidiana",
  [`GET ${RUTAS.cola}`]: "lectura",
  [`POST ${RUTAS.cola}`]: "lectura", // filtros en el cuerpo; no escribe
  [`POST ${RUTAS.colaSimular}`]: "cotidiana",
  [`POST ${RUTAS.colaGuardar}`]: "cotidiana",
  [`GET ${RUTAS.etiquetas}`]: "lectura",
  [`POST ${RUTAS.etiquetas}`]: "lectura",
  [`POST ${RUTAS.etiquetasSimular}`]: "cotidiana",
  [`POST ${RUTAS.etiquetasGuardar}`]: "cotidiana",
  [`GET ${RUTAS.propuestas}`]: "lectura",
  [`POST ${RUTAS.propuestasSimular}`]: "cotidiana", // reglas de categorización, no asesor
  [`POST ${RUTAS.propuestasGuardar}`]: "cotidiana",
  [`POST ${RUTAS.asesorPropuestas}`]: "solo-mac",
  [`GET ${RUTAS.asesorPropuestas}`]: "lectura",
  [`POST ${RUTAS.asesorPropuestasSimular}`]: "solo-capitan",
  [`POST ${RUTAS.asesorPropuestasAplicar}`]: "solo-capitan",
  [`GET ${RUTAS.vivienda}`]: "lectura",
  [`POST ${RUTAS.viviendaSimular}`]: "cotidiana",
  [`POST ${RUTAS.viviendaGuardar}`]: "cotidiana",
  [`POST ${RUTAS.viviendaDeclararSimular}`]: "cotidiana",
  [`POST ${RUTAS.viviendaDeclararGuardar}`]: "cotidiana",
  [`POST ${RUTAS.viviendaQuitarSimular}`]: "cotidiana",
  [`POST ${RUTAS.viviendaQuitarGuardar}`]: "cotidiana",
  [`GET ${RUTAS.reglas}`]: "lectura",
  [`POST ${RUTAS.reglasSimular}`]: "cotidiana",
  [`POST ${RUTAS.reglasGuardar}`]: "cotidiana",
  [`POST ${RUTAS.reglasQuitarSimular}`]: "cotidiana",
  [`POST ${RUTAS.reglasQuitarGuardar}`]: "cotidiana",
  [`GET ${RUTAS.aplicar}`]: "lectura",
  [`POST ${RUTAS.aplicarSimular}`]: "cotidiana", // categorizar el libro, sin ingesta
  [`POST ${RUTAS.aplicarGuardar}`]: "cotidiana",
  [`GET ${RUTAS.corregir}`]: "solo-mac",
  [`POST ${RUTAS.corregirElegir}`]: "solo-mac",
  [`POST ${RUTAS.corregirCausa}`]: "solo-mac",
  [`POST ${RUTAS.corregirSimular}`]: "solo-mac",
  [`POST ${RUTAS.corregirPausar}`]: "solo-mac",
  [`POST ${RUTAS.corregirDescartar}`]: "solo-mac",
  [`POST ${RUTAS.corregirGuardar}`]: "solo-mac",
  [`POST ${RUTAS.corregirAutoSimular}`]: "solo-mac",
  [`POST ${RUTAS.corregirAutoGuardar}`]: "solo-mac",
  [`POST ${RUTAS.corregirCsvSimular}`]: "solo-mac",
  [`POST ${RUTAS.corregirCsvGuardar}`]: "solo-mac",
  [`POST ${RUTAS.corregirSinCuadrarSimular}`]: "solo-mac",
  [`POST ${RUTAS.corregirSinCuadrarGuardar}`]: "solo-mac",
  [`GET ${RUTAS.recorte}`]: "solo-mac",
  ["GET /bandeja"]: "lectura", // retirada: sólo redirige a «Tus estados de cuenta»
  [`POST ${RUTAS.bandejaOrdenarSimular}`]: "solo-mac",
  [`POST ${RUTAS.bandejaOrdenarGuardar}`]: "solo-mac",
  [`POST ${RUTAS.bandejaCargarSimular}`]: "solo-mac",
  [`POST ${RUTAS.bandejaCargarGuardar}`]: "solo-mac",
  // I4 (recibo 0392) + FIC-83: desde su teléfono el capitán sólo MANDA un PDF a la bandeja de la Mac
  // (recibir); simular, incorporar y OCR siguen en la Mac. La pareja no recibe PDF (FC-Entry 047 D2).
  // FIC-99: la pantalla junta la lista de la bandeja, que `GET /bandeja` ya daba a toda persona: abrirla es
  // lectura, y los bloques de elegir, mandar e incorporar se dibujan sólo para quien alcanza sus POST.
  [`GET ${RUTAS.estados}`]: "lectura",
  [`POST ${RUTAS.estadosRecibirGuardar}`]: "solo-capitan",
  [`POST ${RUTAS.estadosSimular}`]: "solo-mac",
  [`POST ${RUTAS.estadosGuardar}`]: "solo-mac",
  [`POST ${RUTAS.estadosOcrSimular}`]: "solo-mac",
  [`POST ${RUTAS.estadosOcrGuardar}`]: "solo-mac",
  [`GET ${RUTAS.tablero}`]: "lectura",
  // The phone's entry page and the household's people: reads. Each act a card offers keeps the class of the route it runs.
  [`GET ${RUTAS.tarjetas}`]: "lectura",
  [`GET ${RUTAS.hogares}`]: "lectura",
  // A new household on this Mac: its folder, its row on the Mac's list and the Terminal that shows its recovery code.
  [`POST ${RUTAS.hogaresCrear}`]: "solo-mac",
  // The message box answers a line of text and writes nothing itself: an expense is handed on (307) to `/anotar/linea`, a PDF goes
  // through `/estados/recibir`; each keeps the class it already had.
  [`POST ${RUTAS.tarjetasMensaje}`]: "lectura",
  [`GET ${RUTAS.tarjetasJs}`]: "lectura",
  // The CFO's drafts are the administrator's alone (so is asking): opening one runs the act's own route, which keeps its class and asks again.
  [`POST ${RUTAS.tarjetasPreparadoAbrir}`]: "solo-capitan",
  [`POST ${RUTAS.tarjetasPreparadoDescartar}`]: "solo-capitan",
  // A shared book's sheets are reads. Its acts are everyday writes; the book's own judge then decides each one (an author's
  // withdrawal, a receiver's confirmation), so this class only keeps whoever reads out.
  [`GET ${RUTAS.libroSaldos}`]: "lectura",
  [`GET ${RUTAS.libroResumen}`]: "lectura",
  [`POST ${RUTAS.libroActo}`]: "cotidiana",
  [`POST ${RUTAS.libroSimular}`]: "cotidiana",
  [`POST ${RUTAS.libroAnotar}`]: "cotidiana",
  [`POST ${RUTAS.libroVistoGuardar}`]: "cotidiana",
  [`POST ${RUTAS.libroFondo}`]: "cotidiana",
  // The bridge to the parents' book is the administrator's alone, the one person linked in both households (FC-Entry 153).
  [`POST ${RUTAS.puenteMandarGuardar}`]: "solo-capitan",
  [`POST ${RUTAS.puentePagoGuardar}`]: "solo-capitan",
  [`POST ${RUTAS.puenteNoEsPagoGuardar}`]: "solo-capitan",
  [`POST ${RUTAS.puenteParteGuardar}`]: "solo-capitan",
  [`POST ${RUTAS.nivelSimular}`]: "cotidiana",
  [`POST ${RUTAS.nivelGuardar}`]: "cotidiana",
  // The «Por decidir» card runs the everyday act of the category queue; a type of another class would need its own route.
  [`POST ${RUTAS.decidirSimular}`]: "cotidiana",
  [`POST ${RUTAS.decidirGuardar}`]: "cotidiana",
  [`GET ${RUTAS.pagos}`]: "lectura",
  [`POST ${RUTAS.pagosSimular}`]: "cotidiana",
  [`POST ${RUTAS.pagosGuardar}`]: "cotidiana",
  [`POST ${RUTAS.pagosRetirarSimular}`]: "cotidiana",
  [`POST ${RUTAS.pagosRetirarGuardar}`]: "cotidiana",
  [`GET ${RUTAS.registro}`]: "lectura",
  [`POST ${RUTAS.registro}`]: "lectura", // I10: abrir el mismo pendiente, sin escribir
  [`GET ${RUTAS.registroIngreso}`]: "solo-mac",
  [`POST ${RUTAS.registroIngresoSimular}`]: "solo-mac",
  [`POST ${RUTAS.registroIngresoGuardar}`]: "solo-mac",
  [`GET ${RUTAS.registroContador}`]: "solo-mac", // a whole year of one person, saved only from the finco window
  [`POST ${RUTAS.registroFicha}`]: "lectura", // abrir ficha no guarda
  [`POST ${RUTAS.registroSimular}`]: "cotidiana",
  [`POST ${RUTAS.registroGuardar}`]: "cotidiana",
  // I5: contestar una diferencia o pedir una lectura es responder un dato (D2 = a): no abre el PDF.
  [`POST ${RUTAS.registroDatoSimular}`]: "cotidiana",
  [`POST ${RUTAS.registroDatoGuardar}`]: "cotidiana",
  // PP7: el paso «confirmar» escribe por los MISMOS actos de la ficha y del dato (su clase es la suya).
  [`POST ${RUTAS.registroConfirmar}`]: "lectura", // abrir el paso no guarda
  [`POST ${RUTAS.registroConfirmarSimular}`]: "cotidiana",
  [`POST ${RUTAS.registroConfirmarGuardar}`]: "cotidiana",
  [`POST ${RUTAS.registroConfirmarDatoSimular}`]: "cotidiana",
  [`POST ${RUTAS.registroConfirmarDatoGuardar}`]: "cotidiana",
  // D4 (recibo 0427): «búscalo en tu estado» compone el acto de Huecos y toma sus MISMAS clases.
  [`POST ${RUTAS.registroBuscar}`]: "lectura",
  [`POST ${RUTAS.registroBuscarSimular}`]: "cotidiana",
  [`POST ${RUTAS.registroBuscarGuardar}`]: "cotidiana",
  // Un refinanciamiento (recibo 0402) es REVERSIBLE: registrarlo es un alta de la ficha más marcas de
  // pago, y deshacerlo retira las marcas y el préstamo (las dos cosas que ya son cotidianas). No lee PDF.
  [`GET ${RUTAS.refinanciar}`]: "lectura",
  [`POST ${RUTAS.refinanciarSimular}`]: "cotidiana",
  [`POST ${RUTAS.refinanciarGuardar}`]: "cotidiana",
  [`POST ${RUTAS.refinanciarDeshacerSimular}`]: "cotidiana",
  [`POST ${RUTAS.refinanciarDeshacerGuardar}`]: "cotidiana",
  // Clase de reserva; sólo retirar/reactivar la reducen con su acción explícita debajo.
  [`POST ${RUTAS.registroBajaSimular}`]: "solo-capitan",
  [`POST ${RUTAS.registroBajaGuardar}`]: "solo-capitan",
  [`GET ${RUTAS.huecos}`]: "lectura",
  [`POST ${RUTAS.huecosDocumento}`]: "lectura",
  [`POST ${RUTAS.huecosCandidatos}`]: "lectura",
  [`POST ${RUTAS.huecosSimular}`]: "cotidiana",
  [`POST ${RUTAS.huecosGuardar}`]: "cotidiana",
  [`GET ${RUTAS.escenario}`]: "lectura",
  [`POST ${RUTAS.escenario}`]: "lectura", // recalcula sin guardar
  [`POST ${RUTAS.escenarioSimular}`]: "cotidiana",
  [`POST ${RUTAS.escenarioGuardar}`]: "cotidiana",
  [`GET ${RUTAS.ordenarCompras}`]: "lectura",
  [`GET ${RUTAS.gasto}`]: "lectura",
  [`GET ${RUTAS.gastoJs}`]: "lectura",
  // «Suscripciones y comisiones» (PR 6): mirar es lectura; decidir no está en la lista cotidiana de D2
  // (FC-Entry 047, anterior a esta pantalla), así que queda del capitán hasta que él lo amplíe.
  [`GET ${RUTAS.suscripciones}`]: "lectura",
  [`POST ${RUTAS.suscripcionesSimular}`]: "solo-capitan",
  [`POST ${RUTAS.suscripcionesGuardar}`]: "solo-capitan",
  [`GET ${RUTAS.presupuesto}`]: "lectura",
  // Poner o retirar un límite por categoría es cotidiano: FC-Entry 056 amplía la lista de FC-Entry 047.
  [`POST ${RUTAS.presupuestoLimitesSimular}`]: "cotidiana",
  [`POST ${RUTAS.presupuestoLimitesGuardar}`]: "cotidiana",
  [`GET ${RUTAS.salud}`]: "lectura", // retirada: sólo redirige a Tu registro
  [`GET ${RUTAS.novedades}`]: "lectura",
  [`GET ${RUTAS.actividad}`]: "lectura", // sólo redirige a Actualizar hoy
  [`POST ${RUTAS.actividadCsvSimular}`]: "cotidiana",
  [`POST ${RUTAS.actividadCsvGuardar}`]: "cotidiana",
  [`POST ${RUTAS.actividadSimular}`]: "cotidiana", // provisional, no estados
  [`POST ${RUTAS.actividadGuardar}`]: "cotidiana",
  // I7 / D2(a): responder una observación del portal no abre documentos ni incorpora movimientos.
  [`GET ${RUTAS.saldoHoy}`]: "lectura",
  [`POST ${RUTAS.saldoHoy}`]: "lectura",
  [`POST ${RUTAS.saldoHoySimular}`]: "cotidiana",
  [`POST ${RUTAS.saldoHoyGuardar}`]: "cotidiana",
  // I8 / D2(a): anotar un gasto es una observación de cada persona; no abre PDF ni toca el libro.
  [`GET ${RUTAS.anotar}`]: "lectura",
  [`POST ${RUTAS.anotar}`]: "lectura",
  [`POST ${RUTAS.anotarSimular}`]: "cotidiana",
  [`POST ${RUTAS.anotarGuardar}`]: "cotidiana",
  // «Escríbelo en una línea»: leer es lectura, escribir es cotidiana (`contrato-linea.mjs`).
  ...CLASES_DE_LINEA,
  [`GET ${RUTAS.semana}`]: "lectura",
  [`POST ${RUTAS.semanaSimular}`]: "cotidiana",
  [`POST ${RUTAS.semanaGuardar}`]: "cotidiana",
  [`POST ${RUTAS.semanaDeshacerGuardar}`]: "solo-capitan",
  [`GET ${RUTAS.cfo}`]: "solo-mac",
  [`POST ${RUTAS.cfoModel}`]: "solo-mac",
  // Launches `claude`: it spends the account and sends totals to Anthropic (§asesor-A9). The phone's message box asks through it for
  // whoever administers (FC-Entry 115, which amends 108); the tab `GET /cfo` and the model choice stay the Mac's.
  [`POST ${RUTAS.semanaPreguntar}`]: "solo-capitan",
  ["GET /comentarios"]: "lectura", // retiradas: sólo redirigen al tablero
  ["GET /comentarios/nuevo"]: "lectura",
  ["GET /comentarios/simular"]: "lectura",
  ["GET /comentarios/guardar"]: "lectura",
  [`POST ${RUTAS.apagar}`]: "solo-capitan",
  // «Ocultar montos» is a setting of the Mac window; the phones decide their amounts by the permission of each person.
  [`POST ${RUTAS.montos}`]: "solo-mac",
  // «Aparatos» (FIC-38): emparejar y revocar aparatos se hace en la Mac y sólo el capitán la usa;
  // ningún rol del hogar los alcanza desde un teléfono.
  [`GET ${RUTAS.aparatos}`]: "solo-mac",
  [`POST ${RUTAS.aparatosEmparejar}`]: "solo-mac",
  [`POST ${RUTAS.aparatosRevocar}`]: "solo-mac",
  [`POST ${RUTAS.aparatosEmparejarAtajo}`]: "solo-mac",
  [`POST ${RUTAS.aparatosEncender}`]: "solo-mac",
  [`POST ${RUTAS.aparatosPersona}`]: "solo-mac",
  [`POST ${RUTAS.aparatosRol}`]: "solo-mac",
  // «Lo que corre solo» (Tu registro): turn the agents of launchd on and off; it changes this Mac, so only the captain on the Mac.
  [`POST ${RUTAS.agentesEncender}`]: "solo-mac",
  [`POST ${RUTAS.agentesApagar}`]: "solo-mac",
  // El atajo «Gasto» (FIC-65): teclear el código es de quien escribe (una persona en lectura no lo logra).
  [`POST ${RUTAS.atajoEmparejar}`]: "cotidiana",
  // Desde finco en el iPhone ya emparejado: quien escribe abre la ventana del atajo de ESE iPhone (sesión de navegador y Origin, como
  // cualquier acto cotidiano; no es una excepción de Origin). Una persona en lectura no la alcanza.
  [`POST ${RUTAS.atajoConectar}`]: "cotidiana",
  // La identidad de la app instalable: bytes fijos, sin cifras del hogar. Igual que el resto, tras la sesión.
  [`GET ${RUTAS.manifiesto}`]: "lectura",
  [`GET ${RUTAS.icono32}`]: "lectura",
  [`GET ${RUTAS.icono180}`]: "lectura",
  [`GET ${RUTAS.icono192}`]: "lectura",
  [`GET ${RUTAS.icono512}`]: "lectura",
});

// No eximen identidad, Host ni Origin (salvo `POST /atajo/emparejar`, que además exime la sesión de navegador y su Origin
// sólo sin cabecera y en JSON: ver `EXCEPCIONES_DE_ORIGEN`). Enrolar verifica ventana y nodo;
// salir exige y revoca exclusivamente la sesión propia (P2). No escriben el modelo.
// /salir queda reservado para P2: P1 no registra ni sirve ese endpoint.
export const EXCEPCIONES_DE_SESION = Object.freeze({ "GET /entrar": "enrolar", "POST /entrar": "enrolar", "POST /salir": "salir",
  "POST /atajo/emparejar": "emparejar-atajo" });

/**
 * LA LLAVE DEL ATAJO «Gasto» abre UNA ruta, y sólo con `Authorization: Bearer`: en las demás, presentarla se
 * niega (`llave-fuera-de-ruta`). Es la única credencial que no es la cookie de sesión.
 */
export const RUTA_DE_LLAVE = `POST ${RUTAS.anotarLinea}`;

/**
 * La EXCEPCIÓN DE ORIGIN, nombrada y de dos rutas: «Atajos» no manda `Origin` (no es un navegador), y el portero
 * exige el suyo en todo POST. Sólo estas dos pasan sin él, y sólo con JSON (un navegador no manda JSON entre
 * orígenes sin un preflight que esta puerta no contesta) y con su credencial: la llave, o el código del QR.
 * Un `Origin` que SÍ viene y no es el nuestro se sigue negando en todas.
 */
export const EXCEPCIONES_DE_ORIGEN = Object.freeze({ [RUTA_DE_LLAVE]: "con-llave", [`POST ${RUTAS.atajoEmparejar}`]: "con-codigo" });

/** Las rutas que además del formulario aceptan un cuerpo JSON (la del atajo). Cualquier otro JSON es 415. */
export const RUTAS_JSON = Object.freeze(Object.keys(EXCEPCIONES_DE_ORIGEN));

const NO_ESCRIBEN = Object.freeze([`POST ${RUTAS.apagar}`]);

/**
 * LO QUE ESCRIBE por la puerta (H11), y por eso pide antes la versión aprobada y el punto diario: todo POST que no es
 * lectura, salvo simular (H9: muestra el plan y su token, no guarda) y apagar la puerta. Decide la CLASE, no el final
 * de la ruta, para que el error quede del lado seguro: una escritura nueva entra guardada sin anotarla aquí, y lo
 * peor que le pasa a una simulación con otro nombre es pagar una guarda de más.
 */
export function escribePorLaPuerta(metodo, ruta, clase) {
  return metodo === "POST" && clase !== "lectura" && !ruta.endsWith("/simular") && !NO_ESCRIBEN.includes(`${metodo} ${ruta}`);
}

/** @param {unknown} [cuerpo] */
export function claseDeRuta(metodo, ruta, cuerpo) {
  if (typeof metodo !== "string" || typeof ruta !== "string") return null;
  const clave = `${metodo} ${ruta}`;
  if (!Object.hasOwn(CLASES_POR_RUTA, clave)) return null;
  if (metodo === "POST" && /** @type {string[]} */ ([RUTAS.registroBajaSimular, RUTAS.registroBajaGuardar]).includes(ruta)) {
    const accion = /** @type {{ accion?: unknown } | null | undefined} */ (cuerpo)?.accion;
    if (["retirar", "reactivar"].includes(/** @type {string} */ (accion))) return "cotidiana";
    if (accion !== "quitar") return null;
  }
  return CLASES_POR_RUTA[clave];
}
