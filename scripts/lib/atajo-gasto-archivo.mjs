// atajo-gasto-archivo — los atajos del iPhone de `docs/atajo-gasto.md` («Gasto emparejar»,
// «Gasto» y «Mandar a finco») como archivos de Atajos, para instalarlos con AirDrop y un toque en vez de añadir las
// acciones a mano. Puro: devuelve el plist SIN firmar; el iPhone sólo importa archivos firmados,
// y firmar es de `shortcuts sign` en la Mac (`scripts/atajo-gasto-archivo.mjs --firmar`).
//
// Cada acción sigue, en orden, un paso de la receta del doc: `atajo-gasto-archivo.test.mjs` exige
// que cada atajo tenga las acciones que dice su encabezado. Las formas de los parámetros son las
// que Atajos escribe al exportar (recibo 0461): un texto literal va como cadena; uno con variables,
// como `WFTextTokenString`, con U+FFFC en el lugar de cada variable y su rango en unidades UTF-16.

import { createHash } from "node:crypto";

export const OBJETO = "\uFFFC";
export const ARCHIVO_LLAVE = "gasto-llave.json";
export const ARCHIVO_PENDIENTE = "gasto-pendiente.json";
/** El nombre con que Atajos instala el que aparece en Compartir. */
const NOMBRE_COMPARTIR = "Mandar a finco";

// La versión de Atajos de macOS 15.7 (`WorkflowKit.framework/Resources/version.plist`), la de la
// Mac donde se generaron por primera vez. Lo que impide abrir el archivo en un iPhone viejo es la
// MÍNIMA, no ésta.
const VERSION_CLIENTE = "3612.0.2.5";
const VERSION_MINIMA = 900;

const ELEMENTO = { Type: "Variable", VariableName: "Repeat Item" };
// Lo que otro atajo, o la persona al correrlo a mano, le pasa a éste (`Shortcut Input`).
const ENTRADA = { Type: "ExtensionInput" };
const INDICE = { Type: "Variable", VariableName: "Repeat Index" };

/** Una variable con nombre (`Establecer variable` / `Añadir a variable`). */
export function variable(nombre) {
  return { Type: "Variable", VariableName: nombre };
}

/**
 * «En mi iPhone», la raíz del almacenamiento local, como la serializa WorkflowKit. Sin
 * `crossDeviceItemID`: ese id es de UN aparato, y sin él Atajos resuelve la carpeta por dominio y
 * subruta. Sin esta carpeta la acción guarda en la carpeta Atajos de iCloud Drive, y la llave no
 * debe salir del iPhone (`SPEC-onboarding§atajo-gasto`).
 */
export function enMiIphone() {
  return {
    displayName: "En mi iPhone",
    fileLocation: {
      WFFileLocationType: "LocalStorage",
      fileProviderDomainID: "com.apple.FileProvider.LocalStorage",
      relativeSubpath: "",
    },
    filename: "File Provider Storage",
  };
}

function adjunto(ref) {
  return { Value: ref, WFSerializationType: "WFTextTokenAttachment" };
}

/** Texto con variables: `WFTextTokenString`, una U+FFFC por variable en su rango UTF-16. */
function textoConVariables(partes) {
  let string = "";
  const attachmentsByRange = {};
  for (const p of partes) {
    if (typeof p === "string") {
      string += p;
    } else {
      attachmentsByRange[`{${string.length}, 1}`] = p;
      string += OBJETO;
    }
  }
  // Sin variables, WorkflowKit escribe la clave sin `attachmentsByRange`.
  const Value = Object.keys(attachmentsByRange).length ? { string, attachmentsByRange } : { string };
  return { Value, WFSerializationType: "WFTextTokenString" };
}

/** Un parámetro de texto: cadena si es literal, `WFTextTokenString` si lleva variables. */
function texto(...partes) {
  return partes.every((p) => typeof p === "string") ? partes.join("") : textoConVariables(partes);
}

function campoTexto(clave, ...partes) {
  return { WFItemType: 0, WFKey: textoConVariables([clave]), WFValue: textoConVariables(partes) };
}

// Un campo «Lista» atado a una variable entera, en la forma que Atajos escribe cuando el campo toma
// una variable. Que la lista de diccionarios llegue como arreglo JSON y no como texto está sin
// comprobar en el iPhone (`docs/atajo-gasto.md`); si llegara como texto, finco niega la línea y la
// cola la conserva.
function campoListaDe(clave, ref) {
  return {
    WFItemType: 2,
    WFKey: textoConVariables([clave]),
    WFValue: { Value: adjunto(ref), WFSerializationType: "WFArraySubstitutableParameterState" },
  };
}

// Una «Lista» con UN diccionario de campos de texto. Un elemento de tipo Texto que cita un diccionario
// lo manda como cadena JSON (`["{\"id\":…}"]`), y finco niega esa línea con `id-invalido`.
function campoListaConDiccionario(clave, ...campos) {
  return {
    WFItemType: 2,
    WFKey: textoConVariables([clave]),
    WFValue: {
      Value: [{ WFItemType: 1, WFValue: diccionario(...campos) }],
      WFSerializationType: "WFArrayParameterState",
    },
  };
}

function campoLista(clave, ...elementos) {
  return {
    WFItemType: 2,
    WFKey: textoConVariables([clave]),
    WFValue: {
      Value: elementos.map((ref) => ({ WFItemType: 0, WFValue: textoConVariables([ref]) })),
      WFSerializationType: "WFArrayParameterState",
    },
  };
}

function diccionario(...campos) {
  return { Value: { WFDictionaryFieldValueItems: campos }, WFSerializationType: "WFDictionaryFieldValue" };
}

// El UUID de cada acción sale de su atajo y su lugar: el mismo repo da el mismo archivo.
function uuidDe(semilla) {
  const h = createHash("sha256").update(semilla).digest("hex").toUpperCase();
  const variante = "89AB"[parseInt(h[16], 16) & 3];
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variante}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function constructor(nombre) {
  const acciones = [];
  const grupos = [];
  const uuid = (etiqueta) => uuidDe(`${nombre}/${acciones.length}/${etiqueta}`);

  /** Añade una acción. Con `salida` devuelve la referencia a su resultado (variable mágica). */
  function accion(id, parametros = {}, salida = null) {
    const p = { ...parametros };
    let ref = null;
    if (salida) {
      p.UUID = uuid(id);
      if (salida.propio) p.CustomOutputName = salida.propio;
      ref = { Type: "ActionOutput", OutputUUID: p.UUID, OutputName: salida.propio ?? salida.nombre };
    }
    acciones.push({ WFWorkflowActionIdentifier: `is.workflow.actions.${id}`, WFWorkflowActionParameters: p });
    return ref;
  }

  function abrir(id, parametros) {
    const grupo = uuid(`grupo-${id}`);
    grupos.push({ id, grupo });
    accion(id, { ...parametros, GroupingIdentifier: grupo, WFControlFlowMode: 0, UUID: uuid(id) });
  }

  return {
    acciones,
    accion,
    /**
     * «Si» de una variable; `condicion` es el código de Atajos (4 «es», 99 «contiene», 100 «tiene algún valor»,
     * 101 «no tiene ningún valor»).
     */
    si(ref, condicion, comparado) {
      const p = { WFCondition: condicion, WFInput: { Type: "Variable", Variable: adjunto(ref) } };
      if (comparado !== undefined) p.WFConditionalActionString = texto(comparado);
      abrir("conditional", p);
    },
    siNo() {
      const { id, grupo } = grupos.at(-1);
      accion(id, { GroupingIdentifier: grupo, WFControlFlowMode: 1 });
    },
    /** «Elegir del menú»: cada `caso(titulo)` abre una rama y `fin()` cierra el menú. */
    menu(pregunta, opciones) {
      abrir("choosefrommenu", { WFMenuPrompt: pregunta, WFMenuItems: opciones });
    },
    caso(titulo) {
      const { id, grupo } = grupos.at(-1);
      accion(id, { GroupingIdentifier: grupo, WFControlFlowMode: 1, WFMenuItemTitle: titulo });
    },
    repetirCon(ref) {
      abrir("repeat.each", { WFInput: adjunto(ref) });
    },
    fin() {
      const { id, grupo } = grupos.pop();
      accion(id, { GroupingIdentifier: grupo, WFControlFlowMode: 2, UUID: uuid(`fin-${id}`) });
    },
    abiertos: () => grupos.length,
  };
}

function obtenerValor(a, ref, clave, propio) {
  return a.accion(
    "getvalueforkey",
    { WFInput: adjunto(ref), WFDictionaryKey: clave },
    { nombre: "Valor del diccionario", propio },
  );
}

function comoTexto(a, ref, propio) {
  return a.accion("gettext", { WFTextActionText: texto(ref) }, { nombre: "Texto", propio });
}

function establecer(a, nombre, ref) {
  a.accion("setvariable", { WFVariableName: nombre, WFInput: adjunto(ref) });
}

function anadir(a, nombre, ref) {
  a.accion("appendvariable", { WFVariableName: nombre, WFInput: adjunto(ref) });
}

function obtenerArchivo(a, archivo, errorSiFalta) {
  return a.accion(
    "documentpicker.open",
    { WFGetFilePath: archivo, WFFile: enMiIphone(), WFShowFilePicker: false, WFFileErrorIfNotFound: errorSiFalta },
    { nombre: "Archivo" },
  );
}

function guardarArchivo(a, ref, archivo) {
  a.accion("documentpicker.save", {
    WFInput: adjunto(ref),
    WFAskWhereToSave: false,
    WFFolder: enMiIphone(),
    WFFileDestinationPath: archivo,
    WFSaveFileOverwrite: true,
  });
}

/** «Mostrar alerta»; con `cancelar`, el botón «Cancelar» detiene el atajo. */
function avisar(a, titulo, mensaje, cancelar = false) {
  a.accion("alert", { WFAlertActionTitle: titulo, WFAlertActionMessage: mensaje, WFAlertActionCancelButtonShown: cancelar });
}

/** «Ejecutar atajo» por nombre: espera a que termine, y un «Detener este atajo» de adentro no detiene al que llama. */
function ejecutar(a, nombre) {
  a.accion("runworkflow", { WFWorkflow: { isSelf: false, workflowName: nombre }, WFWorkflowName: nombre });
}

function postJSON(a, url, cuerpo, encabezados = null) {
  const p = { WFURL: url, WFHTTPMethod: "POST", WFHTTPBodyType: "JSON", WFJSONValues: cuerpo };
  if (encabezados) Object.assign(p, { ShowHeaders: true, WFHTTPHeaders: encabezados });
  return a.accion("downloadurl", p, { nombre: "Contenido de URL" });
}

function hoyConFormato(a, formato, propio) {
  const fecha = a.accion("date", { WFDateActionMode: "Current Date" }, { nombre: "Fecha" });
  return a.accion(
    "format.date",
    { WFDate: texto(fecha), WFDateFormatStyle: "Custom", WFDateFormat: formato },
    { nombre: "Fecha con formato", propio },
  );
}

// Lo que dice cada negativa del canje (`motivo` de `POST /atajo/emparejar`, vocabulario de `MOTIVOS_DE_SESION`).
const NEGATIVAS_DEL_CANJE = [
  ["sin-ventana", "El código venció o ya se usó. Pide otro: con «Conectar el atajo «Gasto»» en finco en este iPhone, o en «Aparatos» en la Mac."],
  ["codigo-incorrecto", "El código no es el correcto. Revísalo con calma: tres fallos cierran el código y habrá que pedir otro, con «Conectar el atajo «Gasto»» en finco o en «Aparatos» en la Mac."],
  ["ventana-cerrada", "Tres fallos cerraron el código. Pide otro: con «Conectar el atajo «Gasto»» en finco en este iPhone, o en «Aparatos» en la Mac."],
  ["nodo-desconocido", "Este iPhone no aparece en Tailscale. Abre la app Tailscale, conéctala y vuelve a intentar."],
  // Sólo una ventana abierta desde el iPhone está atada a un nodo: el paso es pedir otro enlace en finco.
  ["otro-nodo", "Ese código era de otro aparato y se cerró. Abre finco en este iPhone y toca «Conectar el atajo «Gasto»» para pedir uno nuevo."],
];
const NEGATIVA_SIN_MOTIVO = "No se pudo emparejar. Revisa que la Mac esté encendida y este iPhone en Tailscale; si sigue, pide otro código con «Conectar el atajo «Gasto»» en finco en este iPhone, o en «Aparatos» en la Mac.";

// Los motivos con que la puerta niega la LLAVE (`POST /anotar/linea` → 403 `{estado:"negado", motivo}`): el iPhone ya no está emparejado.
const MOTIVOS_SIN_EMPAREJAR = ["sin-sesion", "sesion-caducada", "sesion-revocada", "nodo-cambio", "dispositivo-distinto"];

const RUTA_DEL_CODIGO = "/atajo/emparejar?codigo=";

/**
 * «Gasto emparejar»: toma el enlace de su entrada, del portapapeles o del QR de «Aparatos» (o, si ya conoce la
 * puerta, de un código escrito), canjea el código y guarda la llave. La entrada se acepta como texto y el atajo no
 * aparece en Compartir (`atajo`, opciones).
 */
export function accionesEmparejar() {
  const a = constructor("Gasto emparejar");
  // «Nada», no un «Texto» vacío: el motor de Atajos cuenta un texto vacío como «con valor» y los «Si» de abajo no entrarían.
  establecer(a, "Enlace", a.accion("nothing", {}, { nombre: "Nada" }));

  // Sólo un enlace de emparejar: «Gasto» la llama sin entrada propia y Atajos puede pasarle la salida anterior.
  a.si(ENTRADA, 99, RUTA_DEL_CODIGO);
  establecer(a, "Enlace", ENTRADA);
  a.fin();

  a.si(variable("Enlace"), 101);
  const portapapeles = a.accion("getclipboard", {}, { nombre: "Portapapeles" });
  a.si(portapapeles, 99, RUTA_DEL_CODIGO);
  establecer(a, "Enlace", portapapeles);
  a.fin();
  a.fin();

  a.si(variable("Enlace"), 101);
  const archivoLlave = obtenerArchivo(a, ARCHIVO_LLAVE, false);
  a.si(archivoLlave, 101);
  establecer(a, "Enlace", a.accion("scanbarcode", {}, { propio: "Código escaneado" }));
  a.siNo();
  const anterior = a.accion("detect.dictionary", { WFInput: adjunto(archivoLlave) }, { nombre: "Diccionario" });
  const puertaAnterior = obtenerValor(a, anterior, "puerta", "Puerta anterior");
  a.menu("¿Cómo das el código?", ["Escanear el QR", "Escribir el código"]);
  a.caso("Escanear el QR");
  establecer(a, "Enlace", a.accion("scanbarcode", {}, { propio: "Código escaneado" }));
  a.caso("Escribir el código");
  const escrito = a.accion(
    "ask",
    { WFAskActionPrompt: "Código de 8 caracteres (está en «Aparatos»)", WFInputType: "Text" },
    { nombre: "Entrada proporcionada" },
  );
  establecer(a, "Enlace", a.accion("gettext", { WFTextActionText: texto(puertaAnterior, RUTA_DEL_CODIGO, escrito) }, { nombre: "Texto" }));
  a.fin();
  a.fin();
  a.fin();

  a.si(variable("Enlace"), 101);
  avisar(a, "Sin enlace", "No se leyó ningún enlace ni código. Pide otro con «Conectar el atajo «Gasto»» en finco en este iPhone, o en «Aparatos» en la Mac, y vuelve a intentar.");
  a.accion("exit");
  a.fin();

  const trasCodigo = a.accion(
    "text.split",
    { text: adjunto(variable("Enlace")), WFTextSeparator: "Custom", WFTextCustomSeparator: "codigo=" },
    { nombre: "Texto dividido" },
  );
  const codigo = a.accion(
    "getitemfromlist",
    { WFInput: adjunto(trasCodigo), WFItemSpecifier: "Last Item" },
    { propio: "Código" },
  );
  const trasRuta = a.accion(
    "text.split",
    { text: adjunto(variable("Enlace")), WFTextSeparator: "Custom", WFTextCustomSeparator: "/atajo/emparejar" },
    { nombre: "Texto dividido" },
  );
  const puerta = a.accion(
    "getitemfromlist",
    { WFInput: adjunto(trasRuta), WFItemSpecifier: "First Item" },
    { propio: "Puerta" },
  );
  const respuesta = postJSON(a, texto(puerta, "/atajo/emparejar"), diccionario(campoTexto("codigo", codigo)));
  const llave = obtenerValor(a, respuesta, "llave", "Llave");
  a.si(llave, 101);
  const motivo = comoTexto(a, obtenerValor(a, respuesta, "motivo"), "Motivo");
  establecer(a, "Mensaje", a.accion("gettext", { WFTextActionText: NEGATIVA_SIN_MOTIVO }, { nombre: "Texto" }));
  for (const [clave, mensaje] of NEGATIVAS_DEL_CANJE) {
    a.si(motivo, 4, clave);
    establecer(a, "Mensaje", a.accion("gettext", { WFTextActionText: mensaje }, { nombre: "Texto" }));
    a.fin();
  }
  avisar(a, "No se pudo emparejar", texto(variable("Mensaje")));
  a.accion("exit");
  a.fin();
  const guardado = a.accion(
    "dictionary",
    { WFItems: diccionario(campoTexto("puerta", puerta), campoTexto("llave", llave)) },
    { nombre: "Diccionario" },
  );
  guardarArchivo(a, guardado, ARCHIVO_LLAVE);
  a.accion("showresult", { Text: "Emparejado" });
  if (a.abiertos()) throw new Error("atajo-gasto-archivo: un bloque de «Gasto emparejar» quedó abierto");
  return a.acciones;
}

/**
 * «Gasto»: sin llave avisa y corre «Gasto emparejar»; pide el gasto, lo encola en el iPhone ANTES de enviar y
 * avisa que ya quedó guardado; quita sólo lo contestado, y si la puerta negó la llave dice cuántos esperan.
 *
 * `compartido` es «Mandar a finco»: lo mismo, pero el gasto no se pregunta, llega como el texto que la hoja Compartir
 * le pasa (`Shortcut Input`). Comparte la llave, la cola y la ruta con «Gasto»: no abre nada nuevo en la puerta.
 */
export function accionesGasto({ compartido = false } = {}) {
  const nombre = compartido ? NOMBRE_COMPARTIR : "Gasto";
  const a = constructor(nombre);
  const sinLlave = obtenerArchivo(a, ARCHIVO_LLAVE, false);
  a.si(sinLlave, 101);
  avisar(
    a,
    "Falta emparejar",
    `Este iPhone aún no está emparejado con finco. Se abre «Gasto emparejar» y, al terminar, sigue ${compartido ? "lo que compartiste" : "tu gasto"}.`,
    true,
  );
  ejecutar(a, "Gasto emparejar");
  const tras = obtenerArchivo(a, ARCHIVO_LLAVE, false);
  a.si(tras, 101);
  avisar(a, "Sin emparejar", `El emparejamiento no terminó. Abre «${nombre}» otra vez cuando quieras.`);
  a.accion("exit");
  a.fin();
  a.fin();
  const archivoLlave = obtenerArchivo(a, ARCHIVO_LLAVE, true);
  const llaves = a.accion("detect.dictionary", { WFInput: adjunto(archivoLlave) }, { nombre: "Diccionario" });
  const puerta = obtenerValor(a, llaves, "puerta", "Puerta");
  const llave = obtenerValor(a, llaves, "llave", "Llave");
  const entrada = compartido ? ENTRADA : a.accion(
    "ask",
    { WFAskActionPrompt: "¿Qué gasto?", WFInputType: "Text", WFAllowsMultilineText: true },
    { nombre: "Entrada proporcionada" },
  );
  const renglones = a.accion(
    "text.split",
    { text: adjunto(entrada), WFTextSeparator: "New Lines" },
    { propio: "Renglones" },
  );

  const archivoPendiente = obtenerArchivo(a, ARCHIVO_PENDIENTE, false);
  a.si(archivoPendiente, 101);
  const vacia = a.accion("dictionary", { WFItems: diccionario(campoLista("lineas")) }, { nombre: "Diccionario" });
  establecer(a, "Pendiente", vacia);
  a.siNo();
  const leida = a.accion("detect.dictionary", { WFInput: adjunto(archivoPendiente) }, { nombre: "Diccionario" });
  establecer(a, "Pendiente", leida);
  a.fin();
  establecer(a, "Cola", obtenerValor(a, variable("Pendiente"), "lineas"));
  establecer(a, "Quedan", a.accion("list", { WFItems: [] }, { nombre: "Lista" }));
  establecer(a, "Desemparejado", a.accion("nothing", {}, { nombre: "Nada" }));
  const hoy = hoyConFormato(a, "yyyy-MM-dd", "Hoy");

  a.repetirCon(renglones);
  const instante = hoyConFormato(a, "yyyyMMddHHmmssSSS");
  const id = a.accion("gettext", { WFTextActionText: texto(instante, "-", INDICE) }, { nombre: "Texto" });
  const linea = a.accion(
    "dictionary",
    { WFItems: diccionario(campoTexto("id", id), campoTexto("texto", ELEMENTO), campoTexto("capturada", hoy)) },
    { nombre: "Diccionario" },
  );
  anadir(a, "Cola", linea);
  a.fin();

  const cola = a.accion("dictionary", { WFItems: diccionario(campoListaDe("lineas", variable("Cola"))) }, { nombre: "Diccionario" });
  guardarArchivo(a, cola, ARCHIVO_PENDIENTE);
  // Un error de conexión de «Obtener contenido de URL» detiene el atajo sin más palabras: antes de enviar se dice
  // que lo dictado ya está a salvo, para que ese error no parezca un gasto perdido.
  a.accion("notification", {
    WFNotificationActionTitle: "Gasto guardado en este iPhone",
    WFNotificationActionBody: `Si falla la conexión no se pierde: se vuelve a enviar la próxima vez que abras «${nombre}».`,
    WFNotificationActionSound: false,
  });

  a.repetirCon(variable("Cola"));
  const idEnviado = obtenerValor(a, ELEMENTO, "id", "Id enviado");
  const textoEnviado = obtenerValor(a, ELEMENTO, "texto", "Texto enviado");
  const capturada = obtenerValor(a, ELEMENTO, "capturada", "Capturada");
  const contestado = postJSON(
    a,
    texto(puerta, "/anotar/linea"),
    diccionario(
      campoListaConDiccionario(
        "lineas",
        campoTexto("id", idEnviado),
        campoTexto("texto", textoEnviado),
        campoTexto("capturada", capturada),
      ),
    ),
    diccionario(campoTexto("Authorization", "Bearer ", llave)),
  );
  const negado = comoTexto(a, obtenerValor(a, contestado, "motivo"), "Motivo");
  for (const m of MOTIVOS_SIN_EMPAREJAR) {
    a.si(negado, 4, m);
    establecer(a, "Desemparejado", negado);
    a.fin();
  }
  const resultados = obtenerValor(a, contestado, "resultados");
  const resultado = a.accion(
    "getitemfromlist",
    { WFInput: adjunto(resultados), WFItemSpecifier: "First Item" },
    { nombre: "Elemento de lista" },
  );
  // «Si … es …» sobre un «Valor del diccionario» DETIENE el atajo («Selecciona un valor para cada
  // parámetro de esta acción»); sobre un «Texto» compara, y un id nulo o ausente queda vacío y no coincide.
  const estado = comoTexto(a, obtenerValor(a, resultado, "estado"), "Estado");
  const idContestado = comoTexto(a, obtenerValor(a, resultado, "id"), "Id contestado");
  a.si(idContestado, 4, idEnviado);
  a.si(estado, 4, "pendiente");
  anadir(a, "Quedan", ELEMENTO);
  a.fin();
  a.siNo();
  anadir(a, "Quedan", ELEMENTO);
  a.fin();
  a.fin();

  const quedan = a.accion("dictionary", { WFItems: diccionario(campoListaDe("lineas", variable("Quedan"))) }, { nombre: "Diccionario" });
  guardarArchivo(a, quedan, ARCHIVO_PENDIENTE);
  const cuantas = a.accion("count", { Input: adjunto(variable("Quedan")), WFCountType: "Items" }, { nombre: "Conteo" });
  a.si(variable("Desemparejado"), 100);
  avisar(
    a,
    "Este iPhone dejó de estar emparejado",
    texto(
      "finco ya no reconoce la llave de este iPhone. Gastos que esperan, guardados aquí y sin perder ninguno: ",
      cuantas,
      `. ¿Emparejar otra vez? Al terminar, abre «${nombre}» para enviarlos.`,
    ),
    true,
  );
  ejecutar(a, "Gasto emparejar");
  a.siNo();
  a.accion("showresult", { Text: texto("Quedan sin enviar: ", cuantas) });
  a.fin();
  if (a.abiertos()) throw new Error(`atajo-gasto-archivo: un bloque de «${nombre}» quedó abierto`);
  return a.acciones;
}

/**
 * El atajo completo, listo para serializar. `icono` es {glifo, color} de Atajos; `aceptaTexto` lo deja recibir un
 * texto de entrada (de «Ejecutar atajo» o a mano) sin añadirlo a Compartir: `WFWorkflowTypes` queda vacío; `enCompartir` sí lo añade (`ActionExtension`).
 */
export function atajo(acciones, icono, { aceptaTexto = false, enCompartir = false } = {}) {
  return {
    WFQuickActionSurfaces: [],
    WFWorkflowActions: acciones,
    WFWorkflowClientVersion: VERSION_CLIENTE,
    WFWorkflowHasOutputFallback: false,
    WFWorkflowHasShortcutInputVariables: aceptaTexto || enCompartir,
    WFWorkflowIcon: { WFWorkflowIconGlyphNumber: icono.glifo, WFWorkflowIconStartColor: icono.color },
    WFWorkflowImportQuestions: [],
    WFWorkflowInputContentItemClasses: aceptaTexto || enCompartir ? ["WFStringContentItem"] : [],
    WFWorkflowMinimumClientVersion: VERSION_MINIMA,
    WFWorkflowMinimumClientVersionString: String(VERSION_MINIMA),
    WFWorkflowOutputContentItemClasses: [],
    WFWorkflowTypes: enCompartir ? ["ActionExtension"] : [],
  };
}

/**
 * Los tres archivos: el nombre (sin `.shortcut`) es el nombre con que Atajos los instala. El color
 * es RGBA de la paleta de Atajos (azul y amarillo); el glifo, un código QR y un signo de pesos.
 */
export function atajosGasto() {
  return [
    { nombre: "Gasto emparejar", atajo: atajo(accionesEmparejar(), { glifo: 59819, color: 0x1b9af7ff }, { aceptaTexto: true }) },
    { nombre: "Gasto", atajo: atajo(accionesGasto(), { glifo: 59395, color: 0xffd426ff }) },
    { nombre: NOMBRE_COMPARTIR, atajo: atajo(accionesGasto({ compartido: true }), { glifo: 59395, color: 0xffd426ff }, { enCompartir: true }) },
  ];
}

function escapar(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function nodo(v, sangria) {
  const s = "\t".repeat(sangria);
  if (typeof v === "string") return `${s}<string>${escapar(v)}</string>`;
  if (typeof v === "boolean") return `${s}<${v}/>`;
  if (Number.isInteger(v)) return `${s}<integer>${v}</integer>`;
  if (Array.isArray(v)) {
    if (!v.length) return `${s}<array/>`;
    return [`${s}<array>`, ...v.map((x) => nodo(x, sangria + 1)), `${s}</array>`].join("\n");
  }
  if (v && typeof v === "object") {
    const pares = Object.entries(v);
    if (!pares.length) return `${s}<dict/>`;
    const dentro = pares.flatMap(([k, x]) => [`${s}\t<key>${escapar(k)}</key>`, nodo(x, sangria + 1)]);
    return [`${s}<dict>`, ...dentro, `${s}</dict>`].join("\n");
  }
  throw new Error(`atajo-gasto-archivo: valor sin forma de plist: ${String(v)}`);
}

/** El plist XML que lee `shortcuts sign`. */
export function plistXML(valor) {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    nodo(valor, 0),
    "</plist>",
    "",
  ].join("\n");
}
